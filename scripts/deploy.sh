#!/usr/bin/env bash
# Deploys the LezWatch.TV PWA on the server. Runbook: docs/runbooks/deploy.md.
# Design: docs/superpowers/specs/2026-12-02-auto-deploy-design.md.
#
#   deploy.sh --ssh                      From the deploy key's forced command. Reads
#                                        SSH_ORIGINAL_COMMAND, which must be "deploy <sha>".
#   deploy.sh deploy [<sha>] [--force-sha]
#                                        By hand. No sha means the tip of origin/production.
#                                        --force-sha allows an older production commit.
#   deploy.sh rollback                   By hand. Puts back the version before the current one.
#   deploy.sh install                    Copies this script to .git/lwtv-deploy/deploy.sh, the
#                                        launcher the forced command runs. A good deploy
#                                        refreshes it, and a rollback to a commit without
#                                        scripts/deploy.sh can't break it.
#
# Exit codes: 0 deployed, healthy or superseded; 1 the deploy failed (and was rolled back
# where possible); 2 refused before anything changed.
#
# Everything runs inside main(), called from the last line, so bash has read the whole
# file before `git checkout` rewrites it. Runs on bash 3.2 (the tests run on macOS).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SELF="$SCRIPT_DIR/$(basename "${BASH_SOURCE[0]}")"
if [ -z "${DEPLOY_DIR:-}" ]; then
    case "$SCRIPT_DIR" in
        */.git/lwtv-deploy) DEPLOY_DIR="${SCRIPT_DIR%/.git/lwtv-deploy}" ;;
        *) DEPLOY_DIR="$(cd "$SCRIPT_DIR/.." && pwd)" ;;
    esac
fi
HEALTH_TIMEOUT="${DEPLOY_HEALTH_TIMEOUT:-180}"
HEALTH_INTERVAL="${DEPLOY_HEALTH_INTERVAL:-5}"
FOLLOW_INTERVAL="${DEPLOY_FOLLOW_INTERVAL:-1}"
KEEP_RUN_LOGS=20

DATA_DIR=/var/www/html/database/data
DB_PATH="$DATA_DIR/database.sqlite"
BACKUP_DIR="$DATA_DIR/backups"
KEEP_BACKUPS=5
SSH_REQUEST='^deploy ([0-9a-f]{40})$'

log() { printf 'deploy: %s\n' "$*"; }

refuse() {
    log "$*"
    exit 2
}

# Every Compose call uses the production file only, so compose.override.yaml never
# mounts the checkout over the image.
dc() { docker compose -f compose.yaml "$@"; }

# --- State ------------------------------------------------------------------------------
# Kept inside .git, so it survives checkouts of any commit, never makes the tree dirty
# and never reaches the image (.dockerignore drops .git).
#
#   current               the commit that's deployed
#   previous              what a rollback brings back, with previous_migrations and
#                         previous_images (yes when :previous images exist)
#   pending_*             the same, for the deploy in progress. They become previous_*
#                         only at the switch, so a deploy that stops before it keeps
#                         the rollback target.

deploy_state_dir() { printf '%s/lwtv-deploy' "$(git rev-parse --absolute-git-dir)"; }

state_get() {
    local file
    file="$(deploy_state_dir)/state"
    [ -f "$file" ] || return 0
    sed -n "s/^$1=//p" "$file" | tail -n 1
}

state_set() {
    local file
    file="$(deploy_state_dir)/state"
    mkdir -p "$(dirname "$file")"
    { [ -f "$file" ] && grep -v "^$1=" "$file" || true; printf '%s=%s\n' "$1" "$2"; } >"$file.tmp"
    mv "$file.tmp" "$file"
}

install_launcher() {
    local source="$1" dir
    dir="$(deploy_state_dir)"
    mkdir -p "$dir"
    if [ "$source" -ef "$dir/deploy.sh" ]; then
        return 0
    fi
    cp "$source" "$dir/deploy.sh.tmp"
    chmod 755 "$dir/deploy.sh.tmp"
    mv "$dir/deploy.sh.tmp" "$dir/deploy.sh"
    log "launcher installed at $dir/deploy.sh"
}

# --- Containers and the database --------------------------------------------------------

running() { [ -n "$(dc ps -q "$1" 2>/dev/null || true)" ]; }

# Runs a command in the app image as www-data: in the running app container, or in a
# throwaway one. `run` always replaces the entrypoint, because the image's own entrypoint
# migrates on start. www-data, because root-owned SQLite or WAL files lock PHP-FPM out.
in_app() {
    local bin="$1"
    shift
    if running app; then
        dc exec -T -u www-data app "$bin" "$@"
    else
        dc run --rm --no-deps -T -u www-data --entrypoint "$bin" app "$@"
    fi
}

# 0 when the file exists in the volume, 1 when it doesn't, 2 when it couldn't be checked
# (a container in a restart loop, a Compose error). Callers never read 2 as "absent".
file_state() {
    local out
    out="$(in_app sh -c 'if [ -f "$1" ]; then echo yes; else echo no; fi' sh "$1" 2>/dev/null)" || return 2
    case "$out" in
        yes) return 0 ;;
        no) return 1 ;;
        *) return 2 ;;
    esac
}

# Applied migrations, one per line; nothing when there's no database or no migrations
# table yet. Fails when they couldn't be read.
migration_list() {
    local rc=0
    file_state "$DB_PATH" || rc=$?
    [ "$rc" -eq 1 ] && return 0
    [ "$rc" -eq 0 ] || return 1
    in_app php -r '
        try {
            $db = new PDO("sqlite:" . $argv[1]);
            $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
            $has = $db->query("SELECT 1 FROM sqlite_master WHERE type = \x27table\x27 AND name = \x27migrations\x27")->fetchColumn();
            if (! $has) {
                exit(0);
            }
            foreach ($db->query("SELECT migration FROM migrations ORDER BY id") as $row) {
                echo $row[0], PHP_EOL;
            }
        } catch (Throwable $e) {
            fwrite(STDERR, $e->getMessage() . PHP_EOL);
            exit(1);
        }' -- "$DB_PATH"
}

migration_count() {
    local list
    list="$(migration_list)" || return 1
    printf '%s\n' "$list" | grep -c . || true
}

# A consistent copy taken while the app is live, before the new image migrates.
db_backup() {
    local sha="$1" rc=0
    file_state "$DB_PATH" || rc=$?
    if [ "$rc" -eq 1 ]; then
        log "no database yet; skipping the backup"
        return 0
    fi
    if [ "$rc" -ne 0 ]; then
        log "couldn't check for the database"
        return 1
    fi
    log "backing up the database to backups/pre-$sha.sqlite"
    in_app php -r '
        [$db, $dir, $sha, $keep] = array_slice($argv, 1);
        is_dir($dir) || mkdir($dir, 0775, true);
        // Temporary copies left by any earlier deploy killed partway, with their -journal,
        // -wal and -shm side files: they may still hold the counters.
        foreach (glob("$dir/pre-*.sqlite.tmp*") ?: [] as $stale) {
            @unlink($stale);
        }
        $file = "$dir/pre-$sha.sqlite";
        $tmp = "$file.tmp";
        @unlink($file);
        // The rate-limit counters (hashed addresses) stay out of backups. The copy is
        // cleaned under a temporary name and renamed when clean, so pre-*.sqlite only
        // ever holds a clean copy, even if php is killed partway.
        try {
            (new PDO("sqlite:$db"))->exec("VACUUM INTO " . "\x27" . $tmp . "\x27");
            $copy = new PDO("sqlite:$tmp");
            $copy->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
            if ($copy->query("SELECT 1 FROM sqlite_master WHERE type = \x27table\x27 AND name = \x27ratings_limits\x27")->fetchColumn()) {
                $copy->exec("DELETE FROM ratings_limits");
                $copy->exec("VACUUM");
            }
            $copy = null;
            if (! rename($tmp, $file)) {
                throw new RuntimeException("could not rename the cleaned backup");
            }
        } catch (Throwable $e) {
            $copy = null;
            @unlink($tmp);
            fwrite(STDERR, $e->getMessage() . PHP_EOL);
            exit(1);
        }
        $all = glob("$dir/pre-*.sqlite");
        usort($all, fn ($a, $b) => filemtime($b) <=> filemtime($a));
        foreach (array_slice($all, (int) $keep) as $old) {
            unlink($old);
        }' -- "$DB_PATH" "$BACKUP_DIR" "$sha" "$KEEP_BACKUPS"
}

# Puts the pre-deploy copy back. The stack must be stopped. Stale WAL files go first,
# or SQLite would replay the newer WAL onto the restored file.
db_restore() {
    local sha="$1"
    log "restoring the database from backups/pre-$sha.sqlite"
    dc run --rm --no-deps -T -u www-data --entrypoint sh app -c "set -e; test -f \"$BACKUP_DIR/pre-$sha.sqlite\"; rm -f \"$DB_PATH-wal\" \"$DB_PATH-shm\"; cp \"$BACKUP_DIR/pre-$sha.sqlite\" \"$DB_PATH\""
}

wait_healthy() {
    local deadline=$((SECONDS + HEALTH_TIMEOUT)) svc id status report healthy
    while :; do
        healthy=yes
        report=""
        for svc in app web; do
            id="$(dc ps -q "$svc" 2>/dev/null || true)"
            status=missing
            if [ -n "$id" ]; then
                status="$(docker inspect --format '{{.State.Health.Status}}' "$id" 2>/dev/null || echo unknown)"
            fi
            report="$report $svc=$status"
            [ "$status" = healthy ] || healthy=no
        done
        if [ "$healthy" = yes ]; then
            log "healthy:$report"
            return 0
        fi
        if [ "$SECONDS" -ge "$deadline" ]; then
            log "not healthy after ${HEALTH_TIMEOUT}s:$report"
            return 1
        fi
        sleep "$HEALTH_INTERVAL"
    done
}

app_port() {
    local port=""
    if [ -f .env ]; then
        port="$(sed -n 's/^APP_PORT=//p' .env | tail -n 1 | tr -d '"'"'"'\r ')"
    fi
    printf '%s' "${port:-8069}"
}

# /up answers 200; /api/shows answers 200 with an ETag, then 304 to that ETag.
smoke_check() {
    local base out code etag
    base="http://127.0.0.1:$(app_port)"

    code="$(curl -sS -o /dev/null -w '%{http_code}' "$base/up" || true)"
    if [ "$code" != 200 ]; then
        log "smoke check: /up answered ${code:-nothing}"
        return 1
    fi

    out="$(curl -sS -o /dev/null -D - -w '%{http_code}' "$base/api/shows" || true)"
    code="${out##*$'\n'}"
    etag="$(printf '%s\n' "$out" | tr -d '\r' | grep -i '^etag:' | head -n 1 | sed 's/^[^:]*: *//' || true)"
    if [ "$code" != 200 ] || [ -z "$etag" ]; then
        log "smoke check: /api/shows answered ${code:-nothing}${etag:+ with ETag $etag}"
        return 1
    fi

    code="$(curl -sS -o /dev/null -w '%{http_code}' -H "If-None-Match: $etag" "$base/api/shows" || true)"
    if [ "$code" != 304 ]; then
        log "smoke check: /api/shows answered ${code:-nothing} to its own ETag, not 304"
        return 1
    fi

    log "smoke check passed: /up 200, /api/shows 200 then 304"
}

# The scheduler retries, so a failed sync alone doesn't fail a deploy. The smoke check
# decides: before the first good sync, /api/shows answers 503.
sync_catalogue() {
    if ! dc exec -T -u www-data app php artisan lwtv:sync; then
        log "sync failed; the smoke check decides"
    fi
}

# Points :latest back at the images saved under $1 (pending or previous).
restore_latest_tags() {
    [ "$(state_get "$1_images")" = yes ] || return 0
    docker tag "lwtv-pwa-app:$1" lwtv-pwa-app:latest &&
        docker tag "lwtv-pwa-web:$1" lwtv-pwa-web:latest
}

# --- Over SSH ---------------------------------------------------------------------------

# The deploy runs detached from the SSH session, writing to a log in the state dir, and
# this follows that log. A dropped connection or a cancelled job then can't kill it
# halfway through a build or a rollback. Its exit code comes back through a file.
ssh_deploy() {
    local sha="$1" runs base
    runs="$(deploy_state_dir)/runs"
    mkdir -p "$runs"
    base="$runs/$(date -u +%Y%m%dT%H%M%SZ)-$$"
    : >"$base.log"
    if command -v setsid >/dev/null 2>&1; then
        DEPLOY_RUN="$base" setsid bash "$SELF" __detached "$sha" >>"$base.log" 2>&1 </dev/null &
    else
        DEPLOY_RUN="$base" nohup bash "$SELF" __detached "$sha" >>"$base.log" 2>&1 </dev/null &
    fi
    follow_run "$base"
    prune_runs "$runs"
    exit "$(cat "$base.exit")"
}

follow_run() {
    local base="$1" off=0 size finished pid="" waited=0
    while :; do
        finished=no
        [ -f "$base.exit" ] && finished=yes
        size="$(wc -c <"$base.log" | tr -d ' ')"
        if [ "$size" -gt "$off" ]; then
            tail -c "+$((off + 1))" "$base.log" | head -c "$((size - off))"
            off="$size"
        fi
        [ "$finished" = yes ] && return 0

        if [ -z "$pid" ] && [ -f "$base.pid" ]; then
            pid="$(cat "$base.pid")"
        fi
        if [ -n "$pid" ]; then
            if ! kill -0 "$pid" 2>/dev/null && [ ! -f "$base.exit" ]; then
                log "the deploy process $pid ended without a result; see $base.log"
                printf '1\n' >"$base.exit"
            fi
        else
            waited=$((waited + 1))
            if [ "$waited" -gt 300 ]; then
                log "the deploy process never started; see $base.log"
                printf '1\n' >"$base.exit"
            fi
        fi
        sleep "$FOLLOW_INTERVAL"
    done
}

prune_runs() {
    local file
    ls -1t "$1"/*.log 2>/dev/null | tail -n "+$((KEEP_RUN_LOGS + 1))" | while IFS= read -r file; do
        rm -f "$file" "${file%.log}.exit" "${file%.log}.pid"
    done
}

# --- Steps ------------------------------------------------------------------------------

take_lock() {
    local dir
    dir="$(deploy_state_dir)"
    mkdir -p "$dir"
    exec 9>"$dir/lock"
    flock -n 9 || refuse "another deploy is running"
}

# Refuses when the database has migrations the target commit doesn't ship, because old
# code on a newer schema is how a rollback corrupts data.
migration_guard() {
    local sha="$1" known applied unknown="" name
    applied="$(migration_list)" || refuse "couldn't read the database's migrations; nothing changed"
    known="$(git ls-tree --name-only "$sha" database/migrations/ | sed 's|.*/||; s|\.php$||')"
    while IFS= read -r name; do
        [ -n "$name" ] || continue
        printf '%s\n' "$known" | grep -qxF "$name" || unknown="$unknown $name"
    done <<EOF
$applied
EOF
    if [ -n "$unknown" ]; then
        refuse "the database has migrations $sha doesn't ship:$unknown. Restore an older backup first (docs/runbooks/deploy.md)."
    fi
}

start_deploy() {
    local sha="$1" force="$2" tip current running_commit count
    take_lock
    git fetch --quiet origin production
    tip="$(git rev-parse origin/production)"
    if [ -z "$sha" ]; then
        sha="$tip"
    fi
    sha="$(git rev-parse --verify --quiet "$sha^{commit}")" || refuse "unknown commit"

    if [ "$sha" != "$tip" ]; then
        if [ "$force" != yes ]; then
            log "superseded: $sha is no longer the tip of production ($tip); skipping"
            exit 0
        fi
        git merge-base --is-ancestor "$sha" "$tip" || refuse "$sha isn't on production"
    fi

    [ -z "$(git status --porcelain)" ] || refuse "working tree is not clean; commit or remove local changes in $DEPLOY_DIR first"

    current="$(state_get current)"
    if [ "$sha" = "$current" ]; then
        log "$sha is already running; checking its health only"
        sync_catalogue
        smoke_check || exit 1
        exit 0
    fi

    if [ "$force" = yes ]; then
        migration_guard "$sha"
    fi
    count="$(migration_count)" || refuse "couldn't read the database's migrations; nothing changed"

    # What's running now. A stack set up by hand has no state yet, so use its checkout.
    running_commit="$current"
    if [ -z "$running_commit" ] && running app; then
        running_commit="$(git rev-parse HEAD)"
    fi
    state_set pending_previous "$running_commit"
    state_set pending_migrations "$count"

    # Tag what the containers run, not :latest, which a half-failed build may have moved.
    if running app && running web; then
        docker tag "$(docker inspect --format '{{.Image}}' "$(dc ps -q app)")" lwtv-pwa-app:pending
        docker tag "$(docker inspect --format '{{.Image}}' "$(dc ps -q web)")" lwtv-pwa-web:pending
        state_set pending_images yes
    else
        state_set pending_images no
    fi

    log "checking out $sha"
    git checkout --quiet --detach "$sha"
    # The rest runs from the copy that shipped with this commit. fd 9 (the lock) carries over.
    exec bash "$DEPLOY_DIR/scripts/deploy.sh" __continue "$sha"
}

# Before the switch, nothing has restarted: put the tags and the checkout back and stop.
# previous_* are untouched, so a rollback still goes where it went before.
abort_before_switch() {
    local running_commit
    log "$1; the running version was not touched"
    restore_latest_tags pending || log "couldn't put the :latest tags back; run deploy.sh rollback or deploy again"
    running_commit="$(state_get pending_previous)"
    if [ -n "$running_commit" ]; then
        git checkout --quiet --detach "$running_commit"
    fi
    exit 1
}

# The switch: from here on, a rollback goes to what was running before this deploy.
promote_pending() {
    if [ "$(state_get pending_images)" = yes ]; then
        docker tag lwtv-pwa-app:pending lwtv-pwa-app:previous
        docker tag lwtv-pwa-web:pending lwtv-pwa-web:previous
    fi
    state_set previous "$(state_get pending_previous)"
    state_set previous_migrations "$(state_get pending_migrations)"
    state_set previous_images "$(state_get pending_images)"
}

start_and_check() {
    dc up -d || return 1
    wait_healthy || return 1
    dc exec -T -u www-data app php artisan migrate --force || return 1
    sync_catalogue
    smoke_check
}

continue_deploy() {
    local sha="$1"
    log "building $sha"
    dc build || abort_before_switch "build failed"
    db_backup "$sha" || abort_before_switch "database backup failed"

    promote_pending
    log "starting $sha"
    if ! start_and_check; then
        rollback_to_previous "$sha" || true
        exit 1
    fi

    state_set current "$sha"
    install_launcher "$DEPLOY_DIR/scripts/deploy.sh"
    docker image prune -f >/dev/null || true
    log "deployed $sha"
}

# Undoes the deploy of $1: database (only if it migrated), code, images. Returns 0 if
# the previous version came back healthy. Every step is checked, so it never reports
# success while still running the failed version.
rollback_to_previous() {
    local failed="$1" previous previous_migrations now restore=no rc=0
    previous="$(state_get previous)"
    log "rolling back from $failed"

    if [ -z "$previous" ] || [ "$(state_get previous_images)" != yes ]; then
        dc stop || true
        log "first deploy failed; nothing to roll back to. The stack is stopped and the checkout stays on $failed"
        return 1
    fi

    # Decide about the database while the failed version still runs, so a missing
    # backup is found before the site goes down.
    previous_migrations="$(state_get previous_migrations)"
    if now="$(migration_count)"; then
        [ "${now:-0}" -gt "${previous_migrations:-0}" ] && restore=yes
    else
        log "couldn't read the database's migrations; restoring the backup to be safe"
        restore=yes
    fi
    if [ "$restore" = yes ]; then
        file_state "$BACKUP_DIR/pre-$failed.sqlite" || rc=$?
        if [ "$rc" -ne 0 ]; then
            log "the backup pre-$failed.sqlite is missing or unreadable, so the database can't be put back. Leaving $failed running; see docs/runbooks/deploy.md"
            return 1
        fi
    fi

    dc stop app web scheduler || true
    if [ "$restore" = yes ] && ! db_restore "$failed"; then
        log "the database restore failed; the stack is stopped. See docs/runbooks/deploy.md"
        return 1
    fi
    if ! git checkout --quiet --detach "$previous"; then
        log "couldn't check out $previous; the stack is stopped. See docs/runbooks/deploy.md"
        return 1
    fi
    if ! restore_latest_tags previous; then
        log "couldn't retag the :previous images; the stack is stopped. See docs/runbooks/deploy.md"
        return 1
    fi
    if ! { dc up -d --no-build && wait_healthy && smoke_check; }; then
        log "the previous version $previous did not come back healthy; look now"
        state_set current "$previous"
        return 1
    fi

    state_set current "$previous"
    state_set previous ""
    state_set previous_images no
    log "rolled back to $previous"
}

manual_rollback() {
    local current previous
    take_lock
    current="$(state_get current)"
    previous="$(state_get previous)"
    if [ -z "$previous" ] || [ "$(state_get previous_images)" != yes ] || [ -z "$current" ] || [ "$previous" = "$current" ]; then
        refuse "nothing to roll back to"
    fi
    rollback_to_previous "$current"
}

main() {
    cd "$DEPLOY_DIR"
    local cmd="${1:-}" sha="" force=no arg

    # A detached deploy reports its pid and exit code to the SSH session following it.
    if [ -n "${DEPLOY_RUN:-}" ]; then
        trap '' HUP
        printf '%s\n' "$$" >"$DEPLOY_RUN.pid"
        trap 'printf "%s\n" "$?" >"$DEPLOY_RUN.exit"' EXIT
    fi

    case "$cmd" in
        --ssh)
            # Matched, never evaluated or split: this string comes from the network.
            if [[ "${SSH_ORIGINAL_COMMAND:-}" =~ $SSH_REQUEST ]]; then
                ssh_deploy "${BASH_REMATCH[1]}"
            else
                refuse "refused: the deploy key only runs \"deploy <40-character sha>\""
            fi
            ;;
        __detached)
            [ -n "${DEPLOY_RUN:-}" ] || refuse "__detached runs only from --ssh"
            start_deploy "$2" no
            ;;
        deploy)
            shift
            for arg in "$@"; do
                case "$arg" in
                    --force-sha) force=yes ;;
                    -*) refuse "unknown flag $arg" ;;
                    *) sha="$arg" ;;
                esac
            done
            start_deploy "$sha" "$force"
            ;;
        rollback)
            manual_rollback
            ;;
        install)
            install_launcher "$SELF"
            ;;
        __continue)
            # __continue starts here
            { : >&9; } 2>/dev/null || refuse "__continue runs only from a deploy, which holds the lock"
            [ "${2:-}" = "$(git rev-parse HEAD)" ] || refuse "__continue was given a commit that isn't checked out"
            continue_deploy "$2"
            ;;
        *)
            refuse "usage: deploy.sh deploy [<sha>] [--force-sha] | deploy.sh rollback | deploy.sh install"
            ;;
    esac
}

main "$@"
exit $?
