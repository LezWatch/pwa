# Automated Deploy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A push to `production` that passes CI is deployed to the server over a forced-command SSH key, and rolls itself back if the smoke check fails.

**Architecture:**
- `scripts/deploy.sh` holds every deploy and rollback step. The server runs it through the key's
  forced command, or Mika runs it by hand.
- `.github/workflows/deploy.yml` only opens the SSH connection and does a final public check.
- PHPUnit drives the script against a throwaway git repo, with stubbed `docker`, `curl` and
  `flock` on `PATH`, the same way `tests/Unit/EntrypointTest.php` drives the entrypoint.

**Tech Stack:** bash, Docker Compose, GitHub Actions, PHPUnit (Symfony Process).

**Spec:** `docs/superpowers/specs/2026-12-02-auto-deploy-design.md`

## Global Constraints

- **Compose:** every Compose call is `docker compose -f compose.yaml …`. Never omit `-f`.
- **Database user:** every Compose command that touches the database runs as `www-data`
  (`exec -T -u www-data`, `run --rm --no-deps -u www-data`).
- **The only `--ssh` request:** `SSH_ORIGINAL_COMMAND` must be `deploy <40 lowercase hex>`
  (`^deploy [0-9a-f]{40}$`). Anything else exits 2 and runs no `git` or `docker`.
- **Flags that never come through `--ssh`:** `--force-sha`, `rollback` and the internal
  `__continue` subcommand. They work only on the command line.
- **bash 3.2:** the script must run under macOS's bash 3.2 (the host runs the tests) as well as the
  server's bash. That means no associative arrays, no `mapfile`, and no `${var,,}`. It starts with
  `set -euo pipefail`.
- **Commands by name:** call `docker`, `git`, `curl` and `flock` by name, never by absolute path,
  so the tests can stub them.
- **Test overrides:**
  - `DEPLOY_DIR` (the checkout; default is the script's own repo root).
  - `DEPLOY_HEALTH_TIMEOUT` (default 180 seconds) and `DEPLOY_HEALTH_INTERVAL` (default 5).
- **State file:** `.deploy/state` in the checkout, with `key=value` lines. The keys are
  `current`, `previous` and `previous_migrations`. `/.deploy/` goes in `.gitignore`, and `.deploy`
  goes in `.dockerignore`.
- **Image tags:** `lwtv-pwa-app` / `lwtv-pwa-web`, plus `:previous` for each.
- **Backups:** `database/data/backups/pre-<sha>.sqlite` inside the volume. Keep the newest 5.
- **Smoke base:** `http://127.0.0.1:${APP_PORT}`. `APP_PORT` comes from the checkout's `.env`,
  default `8069`.
- **Exit codes:**
  - 0: deployed, health check passed, or superseded.
  - 1: deploy failed and was rolled back, or the first deploy failed.
  - 2: refused (a bad request, a dirty tree, a non-tip sha, or the migration guard).
- The "Commit" steps run only once Mika has said to commit. Until then, the work stays in the
  working tree. Never use bare `git stash`.
- Never run tests in the app container. Run `vendor/bin/phpunit` on the host. Don't run
  `npm run build`.

## Review Focus

- **A deploy that dies partway through the build:** `:latest` for both images ends up back at the
  running images (`test_failed_build_restores_latest_tags`).
- **A deploy of the sha already running:** no backup, no tagging, no rollback, even when the smoke
  check fails (`test_same_sha_red_smoke_does_not_roll_back`).
- **A first deploy that fails:** there's no `:previous`, so the script stops the stack, exits 1,
  and leaves the checkout on the failed sha (`test_first_deploy_failure_stops_stack`).
- **An injection attempt in `SSH_ORIGINAL_COMMAND`**, like `deploy $(id)`, `deploy <sha>; rm -rf`
  or `rollback`: refused before any `git` or `docker` call (`test_ssh_rejects_*` data provider).
- **A rollback after a deploy with no migrations:** the database is left alone
  (`test_rollback_without_new_migrations_keeps_database`).

---

### Task 1: Request parsing, lock, fetch and guards

**Files:**
- Create: `scripts/deploy.sh`
- Create: `tests/Unit/DeployScriptTest.php`
- Modify: `.gitignore` (add `/.deploy/`), `.dockerignore` (add `.deploy`)

**Interfaces:**
- Produces:
  - **CLI:** `deploy.sh --ssh`, `deploy.sh deploy [<sha>] [--force-sha]`, `deploy.sh rollback`, and
    the internal `deploy.sh __continue <sha>`.
  - **Functions:** `state_get <key>` and `state_set <key> <value>`, which read and write
    `.deploy/state`. `log <msg>` prefixes the message with `deploy:` and prints to stdout.
- **Test harness, in `DeployScriptTest::setUp`:**
  - Make a temp dir holding a bare `origin.git` and a clone `checkout/`.
  - Copy the real `scripts/deploy.sh`, plus a `compose.yaml` and `.gitignore` (with `.env`,
    `/.deploy/` and `/database/data/`), into `checkout/`.
  - Commit, and push to `origin/production`.
  - Make a `bin/` dir of stub scripts (`docker`, `curl`, `flock`). Each appends
    `<name> <args>` to `$STUB_LOG`, and reads its reply from scenario files the test writes. For
    example, `docker` answers `compose … ps -q app` with a fake ID, `inspect` with a fake image ID,
    and `ps --format` with healthy states. `curl` answers with a status code and an ETag header.
  - `run(array $args, array $env = []): Process` prepends `bin/` to `PATH`, sets `DEPLOY_DIR`,
    sets `DEPLOY_HEALTH_TIMEOUT=2` and `DEPLOY_HEALTH_INTERVAL=0`, and runs
    `bash checkout/scripts/deploy.sh …`.
  - Use real `git` for every test.

- [ ] **Step 1: Write the failing tests**
  - `test_ssh_rejects_bad_requests` (data provider with `''`, `'rollback'`, `'deploy abc'`,
    `'deploy $(id)'`, `'deploy <sha>; rm -rf /'`, `'deploy <SHA uppercase>'`, `'deploy <sha> --force-sha'`):
    expects exit 2, and `$STUB_LOG` has no `docker` line.
  - `test_ssh_rejects_non_tip_sha`: push a second commit, then request the first one. Expects
    exit 0 with output `superseded`, and no `docker` line.
  - `test_dirty_tree_refuses`: an untracked, not-ignored file in `checkout/`. Expects exit 2 with
    output `working tree is not clean`, and no `docker` line.
  - `test_holds_lock`: `$STUB_LOG` has a `flock` line before the first `git` action that changes
    anything.
- [ ] **Step 2: Run them and see them fail**
  - Run `vendor/bin/phpunit tests/Unit/DeployScriptTest.php`.
  - Expected: FAIL, because `scripts/deploy.sh` doesn't exist.
- [ ] **Step 3: Implement the entry point in `scripts/deploy.sh`**
  - The whole body sits inside `main()`, and the last line is `main "$@"; exit $?`.
  - **`--ssh`:** match `SSH_ORIGINAL_COMMAND` with `[[ =~ ]]`, never `eval` and never word-split it
    into a command.
  - **The lock:** `exec 9>"$DEPLOY_DIR/.deploy/lock"; flock -n 9 || { log "another deploy is running"; exit 2; }`.
  - **Fetch, then the tip check:** run `git -C "$DEPLOY_DIR" fetch origin production`, then compare
    the sha against `git rev-parse origin/production`. Without `--force-sha`, a sha other than the
    tip exits 0 as superseded.
  - **A clean tree:** `git status --porcelain` must be empty.
- [ ] **Step 4: Run the tests and see them pass**
  - Run the same command. Expected: PASS.
- [ ] **Step 5: Commit**
  - Run `git add scripts/deploy.sh tests/Unit/DeployScriptTest.php .gitignore .dockerignore`.
  - Commit with the message `feat(deploy): add the deploy script's request checks`.

### Task 2: The deploy path

**Files:**
- Modify: `scripts/deploy.sh`, `tests/Unit/DeployScriptTest.php`

**Interfaces:**
- Consumes: `state_get`, `state_set`, `log` and the harness from Task 1.
- Produces:
  - `smoke_check` returns 0 or 1.
  - `wait_healthy` returns 0 or 1.
  - `db_backup <sha>` and `migration_count` (prints an integer).
  - `rollback_to_previous <failed_sha>`, which Task 3 fills in. In this task it's a stub that
    exits 1.

**Steps, in the order the spec gives, with spec step numbers in brackets:**
- [5] **Same sha:** sync and smoke only.
- [6] **Record the current version:** `previous` and `previous_migrations`. Tag `:previous` from
  `docker inspect --format '{{.Image}}' $(docker compose -f compose.yaml ps -q app)`, and the same
  for `web`. Skip the tag when no container is running.
- [7] **Check out and re-exec:** `git checkout --detach <sha>`, then
  `exec bash "$DEPLOY_DIR/scripts/deploy.sh" __continue <sha>`.
- [8] **Build.** If it fails, run `docker tag lwtv-pwa-{app,web}:previous lwtv-pwa-{app,web}:latest`,
  check out `previous` again, and exit 1.
- [9] **Back up the database:** `VACUUM INTO` through `php -r` as `www-data`. Use `exec` when
  `app` is running, otherwise `run --rm --no-deps -u www-data --entrypoint php app`. Prune to 5.
  Skip when `database/data/database.sqlite` doesn't exist. Check for it with a `run … test -f` call.
- [10] **Start:** `up -d`, then `wait_healthy app web`.
- [11] **Migrate.**
- [12] **Sync.** Log a failure, but don't stop on it.
- [13] **Smoke check.**
- [14] **Pass:** `state_set current <sha>`, then `docker image prune -f`.
- [15] **Fail:** any failure in steps 10–13 calls `rollback_to_previous`.

- [ ] **Step 1: Write the failing tests**
  - **`test_deploy_runs_steps_in_order`:** in `$STUB_LOG`, these lines appear in this order:
    1. `compose -f compose.yaml build`
    2. a line containing `VACUUM INTO`
    3. `compose -f compose.yaml up -d`
    4. `exec -T -u www-data app php artisan migrate --force`
    5. `exec -T -u www-data app php artisan lwtv:sync`
    6. `curl` to `/up`, then `/api/shows`, then `/api/shows` with `If-None-Match: "abc"`

    The state file then has `current=<sha>`.
  - **`test_every_compose_call_uses_production_file`:** every `docker compose` line in `$STUB_LOG`
    contains `-f compose.yaml`.
  - **`test_database_commands_run_as_www_data`:** every `exec` or `run` line that mentions
    `artisan`, `VACUUM` or `sqlite` contains `-u www-data`.
  - **`test_reexecs_target_commit_copy`:** commit a version of `deploy.sh` whose `__continue`
    prints `NEW-COPY`. The output contains `NEW-COPY`.
  - **`test_failed_build_restores_latest_tags`:** the `build` stub exits 1. Expects exit 1. The log
    has both `tag lwtv-pwa-app:previous lwtv-pwa-app:latest` and the `web` one. `HEAD` is back at
    `previous`, and there's no `up -d` line.
  - **`test_same_sha_runs_only_sync_and_smoke`:** with `current=<tip>` in state, there's no
    `build`, no `tag`, no `VACUUM`, and no `up -d`.
  - **`test_same_sha_red_smoke_does_not_roll_back`:** the same, but curl `/api/shows` returns 503.
    Expects exit 1, with no `tag` and no `stop` line.
  - **`test_sync_failure_alone_does_not_fail`:** the `lwtv:sync` stub exits 1 and the smoke check
    passes. Expects exit 0.
  - **`test_smoke_needs_304`:** the second `/api/shows` returns 200. Expects exit 1, and
    `rollback_to_previous` is called (output `rolling back`).
  - **`test_unhealthy_times_out`:** `ps` keeps reporting `starting`. Expects exit 1 within
    `DEPLOY_HEALTH_TIMEOUT`.
- [ ] **Step 2: Run them and see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement the deploy path.**
  - **Smoke check:** use `curl -sS -o /dev/null -D - -w '%{http_code}'`, then parse the `ETag`
    header case-insensitively.
  - **Health check:** read health from
    `docker inspect --format '{{.State.Health.Status}}' <id>`.
- [ ] **Step 4: Run the tests and see them pass.** Expected: PASS, with Task 1's tests still
  passing.
- [ ] **Step 5: Commit** with the message
  `feat(deploy): build, back up, start, sync and smoke-check a deploy`.

### Task 3: Rollback and the migration guard

**Files:**
- Modify: `scripts/deploy.sh`, `tests/Unit/DeployScriptTest.php`

**Interfaces:**
- Consumes: `smoke_check`, `wait_healthy`, `migration_count` and `state_*` from Task 2.
- Produces: `rollback_to_previous <failed_sha>`, which is also what `deploy.sh rollback` runs.

**What a rollback does, in order:**
1. `compose stop app web scheduler`.
2. If `migration_count` is greater than `previous_migrations`, run
   `run --rm --no-deps -u www-data --entrypoint sh app -c 'rm -f …-wal …-shm && cp backups/pre-<failed>.sqlite database.sqlite'`.
3. `git checkout --detach <previous>`.
4. Tag both `:previous` images as `:latest`.
5. `up -d --no-build`, then `wait_healthy`, then `smoke_check`.
6. `state_set current <previous>`, then exit 1. The deploy itself failed, even though the rollback
   worked.

**When there's no `previous`, or no `:previous` image (the first deploy):** run `compose stop`,
log `first deploy failed; nothing to roll back to`, and exit 1. The checkout stays on the failed
sha.

**The `--force-sha` guard:** before checking out an older sha, compare the migration names in the
database (`migrate:status`) with `git ls-tree --name-only <sha> database/migrations/`. Exit 2 if
the database has a migration that the target doesn't know.

- [ ] **Step 1: Write the failing tests**
  - **`test_rollback_restores_db_when_migrations_grew`:** `migrate:status` reports 3 migrations
    before the deploy and 4 after, and the smoke check fails.
    - The log has `stop app web scheduler`.
    - Then a `run … -u www-data` line containing `pre-<sha>.sqlite` and `-wal`.
    - Then both tag lines and `up -d --no-build`.
    - Expects exit 1. `HEAD` is `previous`, and `current=<previous>`.
  - **`test_rollback_without_new_migrations_keeps_database`:** the counts are equal. There's no
    `cp` line, but there is `up -d --no-build`.
  - **`test_first_deploy_failure_stops_stack`:** no state file, and the smoke check fails. Expects
    exit 1 and output `nothing to roll back to`. `HEAD` is the failed sha, and there's no `tag` line.
  - **`test_manual_rollback_command`:** `deploy.sh rollback` after a good deploy brings back
    `previous`.
  - **`test_force_sha_refuses_older_schema`:** the database lists a migration that the target
    commit lacks. Expects exit 2, and no `checkout` of the target.
  - **`test_force_sha_rejected_over_ssh`** is already covered by Task 1's data provider. Make sure
    it's there.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement `rollback_to_previous`, the `rollback` subcommand and the guard.**
- [ ] **Step 4: Run the whole `DeployScriptTest` and see it pass.**
- [ ] **Step 5: Commit** with the message
  `feat(deploy): roll back images, code and schema when a deploy fails`.

### Task 4: The deploy workflow

**Files:**
- Create: `.github/workflows/deploy.yml`

**Interfaces:**
- Consumes: the `deploy <sha>` request from Task 1, and the exit codes.
- **The `production` environment's settings:**
  - Secret: `DEPLOY_SSH_KEY`.
  - Variables: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PORT`, `DEPLOY_KNOWN_HOSTS`.

**What goes in the file:**
- **Triggers:** `workflow_run` with `workflows: [CI]`, `types: [completed]` and
  `branches: [production]`, plus `workflow_dispatch`.
- **Job `if`:** `(github.event_name == 'workflow_run' && github.event.workflow_run.event == 'push' && github.event.workflow_run.conclusion == 'success') || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/production')`.
- **Job settings:**
  - `permissions: { actions: read }`
  - `concurrency: { group: deploy-production, cancel-in-progress: false }`
  - `environment: production`
  - `runs-on: ubuntu-24.04`
  - `timeout-minutes: 40`
  - Top-level `env: FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true`, and `defaults.run.shell: bash`,
    as `ci.yml` and `risk-tier.yml` have.
- **Step "Pick the commit":**
  - `SHA` is `workflow_run.head_sha`, or `github.sha` on a manual run.
  - On a manual run, `gh run list --workflow ci.yml --commit "$SHA" --event push --json conclusion`
    must contain `success`. Otherwise fail with `CI hasn't passed on <sha>`.
  - Write `SHA` to `$GITHUB_OUTPUT`.
- **Step "Deploy":**
  - Write the key to `$RUNNER_TEMP/deploy_key` with mode 600, and the known hosts to
    `$RUNNER_TEMP/known_hosts`.
  - Run `ssh -i … -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=… -o ServerAliveInterval=30 -p "$DEPLOY_PORT" "$DEPLOY_USER@$DEPLOY_HOST" "deploy $SHA"`.
  - Pass secrets and variables through `env:`. Never interpolate `${{ }}` inside `run:`.
- **Step "Public check":** `curl -fsS -o /dev/null https://pwa.lezwatchtv.com/up`, with 5 tries
  10 seconds apart.
- **Step "Clean up"** (`if: always()`): `rm -f` the key file.
- **Actions:** no third-party ones. Plain `ssh` is on the runner image.

- [ ] **Step 1: Write the workflow.**
- [ ] **Step 2: Validate it.**
  - Run
    `ruby -ryaml -e 'YAML.load_file(".github/workflows/deploy.yml")'`
    (or `python3 -c 'import yaml…'`). Expected: no error.
  - Then run
    `grep -n '\${{' .github/workflows/deploy.yml`.
    Expected: matches only in `if:`, `env:`, `environment` and `concurrency`, never in `run:`.
- [ ] **Step 3: Commit** with the message
  `ci(deploy): deploy production over a forced-command SSH key`.

### Task 5: The runbook and docs

**Files:**
- Create: `docs/runbooks/deploy.md`
- Modify:
  - `README.md` ("Run on a server": one line linking the runbook for updates and rollbacks).
  - `docs/plans/2026-11-25-app-roadmap.md` ("Server and ops chores": add a `[ ]` item for the
    deploy's one-time setup, before the 0.0.6 release merge).

**The runbook's sections** are the ones in the spec's "The runbook" list, in the same style as
`docs/runbooks/risk-gate.md`, with a jump list. It must include:
- **The `authorized_keys` line:**
  `command="<checkout>/scripts/deploy.sh --ssh",restrict ssh-ed25519 …`.
- **Generating the key:** `ssh-keygen -t ed25519 -N '' -C lwtv-pwa-deploy -f lwtv-pwa-deploy`.
  Paste the private half into the environment secret, then delete the local copy.
- **The known-hosts line:** `ssh-keyscan -p <port> <host>` gives the `DEPLOY_KNOWN_HOSTS` line.
- **The `production` environment:** a deployment branch rule that allows only `production`.
- **The firewall:** opening SSH to GitHub's runners on DreamHost.
- **`flock`:** it's from util-linux. Check that it's on the server.
- **Manual commands:** `scripts/deploy.sh deploy`, `scripts/deploy.sh rollback`,
  `scripts/deploy.sh deploy <sha> --force-sha`, and how to restore a `pre-<sha>.sqlite` by hand.
- **Exit codes**, and what each log line means: `superseded`, `working tree is not clean`,
  `nothing to roll back to`, `rolling back`.
- **What a leaked key can do:** redeploy the `production` tip, or a no-op health check. And what
  it can't: get a shell, pick a sha, or roll back.

- [ ] **Step 1: Write the runbook and the README and roadmap edits.**
- [ ] **Step 2: Check that every command in the runbook matches the script's CLI.** Run
  `grep -n 'deploy.sh' docs/runbooks/deploy.md` against Task 1's CLI.
- [ ] **Step 3: Run the CI checks on the host.**
  - Commands: `vendor/bin/pint --test`, `vendor/bin/phpunit`, `npm test`,
    `npm run build:assets`.
  - Expected: all green.
- [ ] **Step 4: Commit** with the message
  `docs(deploy): add the deploy runbook and link it from the README`.
