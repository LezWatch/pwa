# Automated deploy design

**Date:** 2026-12-02
**Release:** 0.0.6, PR'd into the open `release/0.0.6` (Mika's pick). The release merge that ships
0.0.5 and 0.0.6 is also the first automatic deploy, so the one-time setup has to be done before it.
If the setup isn't there, the job goes red and the server is untouched.
**Server:** Mika's DreamHost dedicated server, serving `https://pwa.lezwatchtv.com` through the
host nginx to the stack on `127.0.0.1:${APP_PORT}`.

## Why

Deploys are manual today. Nothing is in production yet, and the first deploy ships 0.0.5 (the
catalogue sync, which needs a migrate and then `lwtv:sync`) together with 0.0.6 (the app shell,
whose image build has a Node stage). After that, every release PR merged into `production` should
land on the server without Mika having to log in. If a deploy breaks the site, it should put the
last working version back by itself.

## Goals

- A push to `production` that passes CI deploys that commit to the server.
- Every deploy runs the same steps in the same order: update the checkout, build, start, sync,
  smoke check.
- If the smoke check fails, the server rolls back to the images, compose file and database it was
  running before, and the GitHub job goes red.
- Mika can run exactly the same deploy by hand on the server, and roll back by hand.
- The deploy's success or failure shows up in GitHub (the Actions run, plus GitHub's failure email).

## Non-goals

- Zero-downtime deploys. Recreating `app` costs roughly 30–90 seconds of 502s, because `web` waits
  for a healthy `app`, and the healthcheck polls every 30s. That's fine for this site.
  Shortening it, for example with a healthcheck `start_interval`, is a separate `compose.yaml`
  change.
- Staging environments or preview deploys.
- Building images in CI or pushing them to a registry. The server builds from its own checkout.
- Fixing the host nginx's missing `X-Forwarded-*` headers (a separate chore).
- Closing the risk-gate gaps (deferred by Mika).

## Anti-goals

- A leaked deploy key or a compromised workflow that can run arbitrary commands on the server, or
  choose which code it deploys.
- A failed deploy that leaves the site down when the old version could have stayed up.
- A rollback that restores old code against a database that a newer migration has already changed.
- Secrets (`.env`, `secrets/`, the deploy key) in the repo or in workflow logs.

## Constraints

- The repo is **public**. GitHub advises against self-hosted runners on public repos.
- The server must always use `docker compose -f compose.yaml`. Without `-f`, Compose layers
  `compose.override.yaml` on top and mounts the checkout over the image.
- The images are tagged `lwtv-pwa-app` and `lwtv-pwa-web` (implicitly `:latest`), so each build
  overwrites the last unless something keeps a copy.
- The `app` entrypoint runs `php artisan migrate --force` on every start (`RUN_MIGRATIONS=true`),
  before PHP-FPM listens. A migration therefore runs as soon as the new `app` container starts.
- The database is SQLite on the `lwtv-data` named volume. Migrations only go forward.
- `/api/shows` returns **503 `not_synced`** until the first sync. So the smoke check can only pass
  after `lwtv:sync` has run.
- The app image has `pdo_sqlite` but no `sqlite3` command-line tool.
- `.github/*`, `*.sh` and `docker/*` are on the risk gate's high-risk list, so this work's PR needs
  Mika's `human-reviewed`. That's expected; this design doesn't touch the gate.
- Mika will open the server's SSH port to GitHub's runners. Those connect from many changing Azure
  ranges, so in practice the port is open to everyone, and key-only auth is what protects it.
  Setting this up is a one-time runbook step.
- `docker compose exec` and `run` run as **root** by default, but PHP-FPM and the scheduler run
  as `www-data`, and SQLite is in WAL mode (`config/database.php`). If any command touches the
  database as root, it can leave root-owned `-wal`/`-shm` files, or a root-owned database,
  behind, and the app then fails with "readonly database". So every command the script runs
  against the database runs as `www-data` (`exec -u www-data`, `run -u www-data`).

## Approaches

**A. GitHub Actions connects over SSH with a key that can only deploy. Mika picked this.** A
workflow connects to the server with a key held in a GitHub environment secret. On the server,
that key's `authorized_keys` line has a forced command (`command="…",restrict`), so the key can
start the deploy script and do nothing else. All the logic lives in a script in the repo.
- Credentials: a private key in GitHub, and the server's host key pinned in GitHub.
- A compromised workflow or a leaked key can only ask the server to deploy what `production`
  already is.
- Free, since Actions minutes cost nothing on public repos.

**B. A self-hosted runner on the server.** No inbound SSH. But on a public repo, any workflow
that reaches the runner runs code as a user in the `docker` group, which is effectively root.
The runner also has to be kept updated. Rejected.

**C. The server pulls (a systemd timer, or a webhook listener).** GitHub holds no credentials.
But deploys lag by up to one polling interval, and failures are invisible in GitHub unless the
server also holds a token. A webhook listener means running a public HTTP endpoint. This is the
fallback if A ever has to go.

## Design

### The pieces

1. **`scripts/deploy.sh`** in the repo. The server runs it, either through the forced command or by
   hand. It is the only place the deploy and rollback steps live.
2. **`.github/workflows/deploy.yml`**, which SSHes in and starts the script.
3. **One line in `authorized_keys`** on the server, outside the repo, that pins the key to the script.
4. **`docs/runbooks/deploy.md`**, which covers one-time setup, deploying by hand, rolling back by
   hand, and troubleshooting.

### When it runs

- `workflow_run` on the **CI** workflow, `types: [completed]`, `branches: [production]`. It runs
  only when the CI run's `event` is `push` and its `conclusion` is `success`. So a red CI never
  deploys. Because `workflow_run` always runs the default branch's copy of the file, and
  `production` is the default branch, a PR can't change the deploy workflow that runs for it.
- `workflow_dispatch`, for the first deploy and for re-running one. The job checks that `github.ref`
  is `refs/heads/production`. It also checks that the CI workflow concluded `success` on that sha,
  using the job's read-only token. *(My call.)*
- **A superseded commit isn't deployed on its own.** Say A's CI passes, but B lands before A's
  deploy starts. A exits as superseded, and B deploys once its own CI passes. If B's CI fails,
  nothing deploys until a fix lands, and the server keeps running whatever it had. That's the
  intended behaviour. A manual dispatch can't ship B either, because of the CI check above.
- `concurrency: { group: deploy-production, cancel-in-progress: false }`, so deploys queue and one
  is never killed halfway.

### The workflow job

- `environment: production`. The secrets live on that environment, and its deployment branch rule
  allows only `production`. There's no required reviewer, because merging the release PR (after
  `human-reviewed`) is the approval. *(My call.)*
- `permissions: { actions: read }`, only so a manual run can read CI's result. It has no write
  access.
- It doesn't check out the repo. It needs nothing from it.
- Secrets and variables on the environment:
  - `DEPLOY_SSH_KEY` (secret): an ed25519 private key with no passphrase.
  - `DEPLOY_KNOWN_HOSTS` (variable): the server's `ssh-keyscan` line, so a spoofed host fails.
  - `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PORT` (variables).
- Steps:
  1. Write the key to a temp file with mode 600, and write `known_hosts` from the variable.
  2. Run `ssh -o StrictHostKeyChecking=yes -o UserKnownHostsFile=… -i … user@host "deploy <sha>"`,
     where `<sha>` is `workflow_run.head_sha` (or `github.sha` on a manual run).
     - The script's output streams into the job log.
     - Its exit code is the job's result.
     - The SSH call gets a `timeout-minutes` long enough for the first Node build (30).
  3. A final public check from the runner: `https://pwa.lezwatchtv.com/up` answers 200. This step
     only turns the job red; it doesn't roll back, because the server-side check already passed and
     the fault is likely the host nginx or DNS. *(My call.)*
- The key file is removed in an `always()` step. Actions masks the secret in logs.

### The forced command

```
command="/path/to/checkout/scripts/deploy.sh --ssh",restrict ssh-ed25519 AAAA… lwtv-pwa-deploy
```

- `restrict` turns off port, agent and X11 forwarding and the pty.
- The script reads what the workflow asked for from `SSH_ORIGINAL_COMMAND`.
- **The only accepted request is `deploy <40-hex sha>`**. Anything else exits non-zero without
  doing anything.
- The key goes on the user that owns the checkout and runs Docker. It's a dedicated key, not
  Mika's personal one. *(My call. A separate `lwtv-deploy` user would be tidier, but it needs its
  own checkout permissions and `docker` group membership. The runbook shows both.)*

### What `scripts/deploy.sh` does

Run as `deploy.sh --ssh` (from the key) or `deploy.sh deploy [sha]` / `deploy.sh rollback` (by
hand). Without a sha, a manual deploy takes the tip of `origin/production`.

**Before anything changes:**

1. **Lock.** Hold `flock` on a lock file so two deploys never overlap, even a manual one alongside
   an automatic one.
2. **Fetch.** Run `git fetch origin production` over HTTPS. The repo is public, so the server needs
   no GitHub credentials.
3. **Check the sha.** It must be exactly `origin/production`'s tip after the fetch.
   - If it isn't, a newer push is already queued behind this one. Log "superseded" and exit 0.
   - This is what stops a caller from choosing an older commit.
4. **Check the tree.** It must be clean (`git status --porcelain` empty; `.env` and `secrets/` are
   gitignored). Otherwise stop with an error, without changing anything.
5. **Same sha?** If the target equals the `current` sha in the state file, this is a health check,
   not a deploy:
   - Run only the sync (step 12) and the smoke check (step 13).
   - Don't tag images, record `previous`, back up or roll back.
   - If the check goes red, the job goes red and nothing changes. Nothing was swapped, so
     rolling back wouldn't fix anything. *(My call.)*

**Update and build. The old version keeps serving until the switch:**

6. **Remember the current version.**
   - Record the current `HEAD` as `previous` in the state file.
   - Also record the number of applied migrations, from `migrate:status`, as `previous_migrations`.
   - Tag the images the **running containers** use (their image IDs, from `docker compose ps -q`
     and `docker inspect`) as `lwtv-pwa-app:previous` and `lwtv-pwa-web:previous`. Use the
     containers, not `:latest`, because a half-failed earlier build may have moved `:latest`.
   - The state file lives somewhere that is both gitignored and in `.dockerignore`, so the `app`
     stage's `COPY . .` never bakes it into the image.
7. **Check out the target.** Run `git checkout --detach <sha>`. Then **re-exec the new commit's
   copy of `deploy.sh`** with an internal flag, so the steps that follow are the ones that shipped
   with this commit. The script wraps everything in a `main` function called from its last line,
   so bash has parsed the whole file before the checkout rewrites it.
8. **Build.** Run `docker compose -f compose.yaml build`.
   - If the build fails, retag `:previous` back to `:latest` for both images, because the `app`
     target may already have replaced `:latest` before `web` failed. Then check out `previous`
     again and exit non-zero.
   - Nothing has been restarted at this point, so the old containers never stopped serving.

**Switch to the new version:**

9. **Back up the database.** This happens before the new `app` starts, because the entrypoint
   migrates on start.
   - Run `VACUUM INTO` through PHP's PDO as `www-data`, writing to
     `database/data/backups/pre-<sha>.sqlite` on the volume. This takes a consistent copy while
     the app is live.
   - Run it in the `app` container if it's running. Otherwise use a one-off
     `run --rm --no-deps -u www-data --entrypoint php app`, so a retry after a failed first
     deploy still gets a backup.
   - Keep the newest five.
   - Skip the backup only when there's no database file yet (the very first deploy).
10. **Start.** Run `docker compose -f compose.yaml up -d`. Then wait until `app` and `web` report
    `healthy` (bounded wait, about 3 minutes).
11. **Migrate.** Run `docker compose -f compose.yaml exec -T -u www-data app php artisan migrate --force`.
    This normally does nothing, since the entrypoint already migrated. It's there so the log shows
    the migrate state and the step is explicit. A failure counts as a failed deploy.
12. **Sync.** Run `docker compose -f compose.yaml exec -T -u www-data app php artisan lwtv:sync`. A sync
    failure doesn't fail the deploy by itself, because the scheduler retries. The smoke check
    decides. *(My call.)*

**Check it:**

13. **Smoke check against `http://127.0.0.1:${APP_PORT}`** from the host. This goes through the
    stack's nginx and PHP-FPM, but not the host nginx.
    - `GET /up` returns 200.
    - `GET /api/shows` returns 200 with an `ETag`.
    - `GET /api/shows` with `If-None-Match: <that ETag>` returns 304.
14. **Pass.** Record the target as `current` in the state file, prune old images (`docker image
    prune -f`, dangling only), and exit 0.
15. **Fail.** If any step from 10 to 13 fails, roll back automatically, then exit non-zero.

### Rollback

`deploy.sh rollback` runs the same steps the automatic rollback does:

1. Stop `app`, `web` and `scheduler`, so nothing writes to the database while it's being swapped.
2. **Restore the database only if the deploy being undone changed the schema.** That's when the
   applied-migration count now is higher than `previous_migrations`. *(My call.)*
   - If it is, copy `pre-<sha>.sqlite` over the live database using a throwaway container as
     `www-data` (for example `run --rm --no-deps -u www-data --entrypoint sh app -c '…'`).
   - Delete any `database.sqlite-wal` and `-shm` first, so a newer WAL can't be replayed onto the
     restored file.
   - That puts the database back to its pre-migration shape. Anything written since is lost, so
     the next sync fetches it again.
   - If the schema didn't change, the database stays as it is, and so does every sync run since.
3. Check out the `previous` sha, so `compose.yaml` and the code match the images.
4. Tag `:previous` back to `:latest` for both images.
5. Run `docker compose -f compose.yaml up -d --no-build`, wait for health, and run the same smoke
   check. Record `previous` as `current`.

**First deploy:** there is nothing to roll back to. The script stops the new containers, leaves the
checkout on the failed sha so Mika can look, and exits non-zero. The runbook says so.

The script keeps only one `previous`. To go back further by hand, run `deploy.sh deploy <sha>
--force-sha`. The flag is accepted only on the command line, never through `--ssh`.
- It refuses when the database has applied migrations that the target commit's
  `database/migrations/` doesn't contain, because old code on a newer schema is the third anti-goal.
- The runbook shows how to restore one of the five `pre-<sha>.sqlite` backups by hand first, and
  then pin. *(My call.)*

### The runbook (`docs/runbooks/deploy.md`)

Same style as `docs/runbooks/risk-gate.md`, with a jump list at the top. Sections:

1. **How it works**, in a few lines.
2. **One-time setup.**
   - On the server: clone to the chosen path, create `.env` and `secrets/`, generate the key, add
     the `authorized_keys` line, run `ssh-keyscan`.
   - In GitHub: create the `production` environment with its branch rule, its secret and its
     variables.
   - Allow GitHub's SSH in the DreamHost firewall.
3. **First deploy**, to be watched: run the workflow by hand, or run the script on the server.
4. **Deploy by hand:** `scripts/deploy.sh deploy`.
5. **Roll back by hand:** `scripts/deploy.sh rollback`, plus pinning an older sha.
6. **Troubleshooting by symptom:** host key mismatch, "superseded", dirty tree, build failure, a red
   smoke check, a red public check.
7. **Rotate the deploy key.**
8. **What a leaked key can do**, and what it can't.

The README's "Run on a server" section stays the manual first-install guide and links to the
runbook.

## Left to the builder

- Exact names for the internal flag and the state-file keys.
- How the wait-for-health loop polls (`docker compose ps --format json` or `docker inspect`).
- How to make the script testable. For example, a `DEPLOY_DRY_RUN` mode, or a `DOCKER`/`GIT`
  command override so a test can stub them. Also whether to add `shellcheck` to CI.
- The exact `ssh` options beyond the ones named above.
- Where the state file lives (it must be gitignored and in `.dockerignore`).
- How to count applied migrations, and how to compare them with a target commit's migration files.

## Changes made during the build and the final review

These replace the parts of the design above that they contradict.

- **State location.** The state file is `.git/lwtv-deploy/state`, not a file in `.deploy/`.
  Older commits don't ignore `.deploy/`, so after a rollback to one of them the tree would
  look dirty. `.git` is also never copied into the image.
- **The launcher.** The forced command runs `.git/lwtv-deploy/deploy.sh --ssh`, a copy of
  `scripts/deploy.sh`.
  - `deploy.sh install` puts it there, and every good deploy refreshes it.
  - Without it, a rollback to a commit from before the script would delete what the key
    runs. That includes the stack Mika set up by hand, before 0.0.6.
- **Detached runs.** `--ssh` starts the deploy detached (`setsid`, or `nohup` without it),
  writing to `.git/lwtv-deploy/runs/<time>-<pid>.log`. The session follows that log and
  returns its exit code. A dropped connection or a cancelled job can't kill a deploy halfway.
- **Pending, then previous.**
  - The running version is recorded as `pending_*`, with `:pending` image tags.
  - It becomes `previous_*` and `:previous` only at the switch, just before `up -d`.
  - So a deploy that fails at the build or the backup keeps the earlier rollback target.
- **Probes that fail are failures.**
  - The checks for "is there a database" and "how many migrations" tell "absent" apart
    from "couldn't check".
  - Before the switch, a failed check refuses (exit 2).
  - During a rollback, migrations that can't be read mean the backup is restored, to be safe.
- **Rollback checks before stopping.**
  - When a restore is needed, the backup must exist before the stack is stopped.
    Otherwise the failed version is left running, and the run exits 1.
  - Every later rollback step (checkout, retag) is checked, so a rollback never reports
    success while still running the failed version.
- **A manual pin can't skip ahead.** `--force-sha` also requires the commit to be on
  `production`.
