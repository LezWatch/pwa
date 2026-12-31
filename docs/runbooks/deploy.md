# Deploy runbook

When a PR merges into `production` and CI passes on it, GitHub deploys that commit to
the server at `https://lezwatchtv.app`. If the new version fails its check, the
server puts the old one back by itself. This page covers setting that up, deploying
or rolling back by hand, and fixing it when it goes wrong.

**Jump to:**

* [How it works](#1-how-it-works) ·
* [One-time setup](#2-one-time-setup) ·
* [The first deploy](#3-the-first-deploy) ·
* [Deploy by hand](#4-deploy-by-hand) ·
* [Roll back by hand](#5-roll-back-by-hand) ·
* [Troubleshooting](#6-troubleshooting-by-symptom) ·
* [Rotate the deploy key](#7-rotate-the-deploy-key) ·
* [What a leaked key can do](#8-what-a-leaked-key-can-do) ·
* [Move from pwa.lezwatchtv.com](#9-move-from-pwalezwatchtvcom)

Design: `docs/superpowers/specs/2026-12-02-auto-deploy-design.md`.

---

## 1. How it works

**The pieces:**

* **`.github/workflows/deploy.yml`** runs after **CI** passes on a push to
  `production`, or when you start it by hand from the Actions tab. It connects to the
  server over SSH and sends `deploy <sha>`.
* **The deploy key** can't open a shell. Its `authorized_keys` line forces the
  **launcher**, `.git/lwtv-deploy/deploy.sh --ssh`, which accepts nothing but
  `deploy <sha>` for the tip of `production`.
  * The launcher is a copy of `scripts/deploy.sh` that lives inside `.git`, so no
    checkout can delete it. Each good deploy refreshes it.
  * It fetches the code itself, from the public repo.
* **The deploy runs detached** from the SSH session. It writes to
  `.git/lwtv-deploy/runs/<time>-<pid>.log`, and the session follows that log into the
  Actions log. So a dropped connection or a cancelled job can't stop it halfway
  through a build or a rollback. The last 20 run logs are kept.

**What a deploy does, in order:**

1. Take a lock and fetch `production`.
2. Skip the commit if it's no longer the tip. A newer push is already queued.
3. Refuse a checkout with local changes.
4. Record what's running and tag its images `:pending`. If the database can't be
   read, stop here.
5. Check out the new commit, and run that commit's copy of the script.
6. `docker compose -f compose.yaml build`. The old version keeps serving while it
   builds.
7. Back up the database to `database/data/backups/pre-<sha>.sqlite` on the volume.
   The newest five are kept.
8. **The switch.** `:pending` becomes `:previous`, the rollback target.
9. `up -d`, wait for `app` and `web` to be healthy, run `migrate --force`, then
   `lwtv:sync`.
10. Run the smoke check against `http://127.0.0.1:${APP_PORT}`: `/up` answers 200,
    then `/api/shows` answers 200, then 304 to its own ETag.
11. **If any of steps 9–10 fails, roll back:**
    * Stop the stack.
    * Restore the database if the deploy ran new migrations, or if the migrations
      can't be read.
    * Check out the previous commit, and retag `:previous` as `:latest`.
    * Start the stack and check it again.

    The job goes red either way.

**If step 6 or 7 fails,** nothing has restarted. The script puts the `:latest` tags and
the checkout back, and the rollback target stays what it was.

The workflow then checks `https://lezwatchtv.app/up` from GitHub. That covers the
host nginx and TLS. If only that check fails, the job goes red, but nothing is
rolled back.

**Expect about 30–90 seconds of 502s** while `app` restarts. Its healthcheck polls every
30 seconds, and `web` waits for it.

**The script's record** is in `.git/lwtv-deploy/state`:

* `current`: what's deployed.
* `previous`: what a rollback brings back, with `previous_migrations` and
  `previous_images`.
* `pending_*`: the same values for the deploy in progress.

**Exit codes:**

* **0:** deployed, healthy, or superseded.
* **1:** the deploy failed. It was rolled back where that was possible.
* **2:** refused before anything changed.

## 2. One-time setup

Do this before the 0.0.6 release merges. That merge is the first automatic deploy. If
any of this is missing, the job fails at its first SSH step, and the server is untouched.

### On the server

1. **Pick the deploy user.** It's the account that owns the checkout and can run Docker
   (it must be in the `docker` group).

   It can be your existing user with a separate key, or a dedicated `lwtv-deploy` user.
   For a dedicated user: create it, add it to `docker`, and make it the owner of the
   checkout (`chown -R lwtv-deploy: <checkout>`).

   Either way, membership of `docker` is effectively root on the box. The forced command
   is what keeps the deploy key from using it. The forced command applies only to the
   deploy key's line in `authorized_keys`, so your own key still logs in as usual. If
   you use your own user, which already has `sudo`, joining `docker` changes little. If
   you use a dedicated user, give it no password login and no other key without a
   forced command.

   **On DreamHost, turn on SSH for the user as well as the server.** The panel has
   separate SSH settings for the server and for each user. A user without SSH access
   is refused with `Permission denied (publickey,…)` even when the key is right, so
   it looks exactly like a wrong key.

   **Add the user to `docker`.** Docker commands talk to the Docker service through
   `/var/run/docker.sock`. Only root and the `docker` group can use that socket, which is
   why a user outside the group needs `sudo`. The deploy runs without `sudo`, so the
   group is required. First check the socket belongs to the group:

   ```bash
   ls -l /var/run/docker.sock
   ```

   The owner columns should read `root docker`. If they read `root root`, there are two
   possible causes.

   **The `docker` group didn't exist when Docker started.** Create it, then restart
   both Docker units. `docker.socket` owns the socket, so restarting `docker` alone can
   leave it as it was:

   ```bash
   sudo groupadd docker
   ```

   ```bash
   sudo systemctl restart docker.socket docker
   ```

   **An override sets the group back to `root`.** Still `root root` after the restart?
   Look at every file systemd reads for the socket:

   ```bash
   systemctl cat docker.socket
   ```

   The last `SocketGroup=` line wins. On the DreamHost server,
   `/etc/systemd/system/docker.socket.d/override.conf` sets `SocketGroup=root`, so only
   root can use Docker. DreamHost has confirmed it's fine to change. Don't edit their
   file. Add a drop-in that sorts after it, so it wins and survives if theirs is
   rewritten:

   ```bash
   printf '[Socket]\nSocketGroup=docker\n' | sudo tee /etc/systemd/system/docker.socket.d/zz-docker-group.conf
   ```

   ```bash
   sudo systemctl daemon-reload && sudo systemctl restart docker.socket docker
   ```

   Restarting Docker restarts every container on the server. Then check
   `ls -l /var/run/docker.sock` reads `root docker`.

   Then add the user. Keep the `-a`, or `usermod` replaces the user's other groups:

   ```bash
   sudo usermod -aG docker lwtv-deploy
   ```

   A new group only takes effect at the user's next login. Log in as that user again,
   and check this works without `sudo`:

   ```bash
   docker ps
   ```

2. **Make the checkout,** if there isn't one yet. Clone over **HTTPS**, so fetching
   needs no GitHub credentials:

   ```bash
   git clone --branch production https://github.com/LezWatch/pwa.git /path/to/pwa
   ```

   Then follow the README's "Run on a server" steps 1–2: create `.env`, set `APP_KEY`,
   and put the Google key in `secrets/` if the admin needs it.

   **Don't skip `APP_KEY`.** Without it, the public site and the API still work, but
   the admin answers 500, because only the admin uses encrypted cookies. Set it once
   and keep a copy. Changing it later signs out everyone using the admin. Nothing else in the
   checkout should be edited by hand. The deploy refuses a working tree with local
   changes.

   **On the server, always run `docker compose -f compose.yaml …`.** The checkout also
   has `compose.override.yaml`, which is tracked for local development, and a plain
   `docker compose` loads it on top. It mounts the checkout over the built image and
   sets `APP_ENV=local` and `APP_DEBUG=true`, so `app` never becomes healthy. The
   deploy script always passes `-f compose.yaml`.

3. **Check the tools are there.** `flock` comes with util-linux, and `setsid` should
   be there too. Both should be on any Debian or Ubuntu install:

   ```bash
   command -v flock setsid git docker curl
   ```

4. **Install the launcher.** Run this as the deploy user, in the checkout:

   ```bash
   bash scripts/deploy.sh install
   ```

   It prints `deploy: launcher installed at /path/to/pwa/.git/lwtv-deploy/deploy.sh`.
   Every good deploy refreshes it after that.

5. **Make the key,** on any machine:

   ```bash
   ssh-keygen -t ed25519 -N '' -C lwtv-pwa-deploy -f lwtv-pwa-deploy
   ```

   Add one line to the deploy user's `~/.ssh/authorized_keys`. It's all one line, with
   your checkout path and the contents of `lwtv-pwa-deploy.pub`:

   ```text
   command="/path/to/pwa/.git/lwtv-deploy/deploy.sh --ssh",restrict ssh-ed25519 AAAA… lwtv-pwa-deploy
   ```

   `restrict` turns off port, agent and X11 forwarding and the terminal. Keep the
   private half, `lwtv-pwa-deploy`. It becomes the `DEPLOY_SSH_KEY` secret in GitHub
   (below), and you delete it after that.

6. **Get the host key line** that GitHub will pin:

   ```bash
   ssh-keyscan -p 22 <server-host> 2>/dev/null | grep ed25519
   ```

7. **Let GitHub's runners reach SSH.** In the DreamHost firewall, allow SSH on the
   deploy port from anywhere. GitHub's runners connect from a large and changing set
   of addresses, so an allowlist won't hold. Key-only login is what protects the port,
   so check `PasswordAuthentication no` is set in `sshd_config`.

8. **Put the host nginx in front.** The stack only listens on `127.0.0.1:${APP_PORT}`
   (8069 unless `.env` says otherwise). The host nginx handles the domain and TLS, and
   passes requests on.

   First check nothing else on the server is using the port:

   ```bash
   ss -ltn | grep 8069
   ```

   If that prints anything, pick a free port, set `APP_PORT` in the checkout's `.env`,
   and use that port below. The deploy's smoke check reads `APP_PORT` from `.env`.

   Create `/etc/nginx/sites-available/lezwatchtv.app`, with HTTP only. Certbot adds
   the TLS lines and the redirect to HTTPS in the next step:

   ```nginx
   server {
       listen 80;
       listen [::]:80;
       server_name lezwatchtv.app;

       location / {
           proxy_pass http://127.0.0.1:8069;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```

   The two `X-Forwarded-*` lines are the ones that matter. They let Laravel see the
   visitor's real address, and that the request came in over HTTPS. It believes them
   only from private addresses, so they can't be faked from outside. It takes the host
   name from `APP_URL` and ignores forwarded host headers.

   Don't turn on gzip or caching for this site. The app's own nginx already sends the
   cache headers and ETags. nginx gzipping a proxied response weakens its ETag, and the
   API's 304s haven't been tested with weak ETags. Proxied responses aren't gzipped
   unless `gzip_proxied` is set somewhere, so leave that off.

   Turn the site on, check the config, and reload:

   ```bash
   sudo ln -s /etc/nginx/sites-available/lezwatchtv.app /etc/nginx/sites-enabled/
   ```

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

   Then get the certificate. Certbot edits the site file to add TLS and the redirect,
   and renews the certificate on its own:

   ```bash
   sudo certbot --nginx -d lezwatchtv.app
   ```

   The DNS for `lezwatchtv.app` must already point at the server, or certbot can't
   verify it. Until the first deploy, the site answers 502. That's expected.

   The old address, `pwa.lezwatchtv.com`, only redirects here. Its server block is in
   [section 9](#9-move-from-pwalezwatchtvcom).

   **Check the forwarding.** The ratings limits depend on it. Do these once the first
   deploy is up, and again after any change to the host nginx.

   a. Look at what the host nginx sends:

   ```bash
   sudo nginx -T | grep -n X-Forwarded-For
   ```

   Every line must say `$proxy_add_x_forwarded_for` or `$remote_addr`. If one says
   `$http_x_forwarded_for`, a client's own header is passed straight through. Fix it
   before going on.

   b. Confirm that a forged header changes nothing. Check (a) is the one that decides;
   this confirms it. Run the burst from another machine, such as a laptop on a
   different network, not from the server. It sends 35 `DELETE` requests to the
   ratings API, each with a different forged `X-Forwarded-For` from the documentation
   ranges:

   ```bash
   for i in $(seq 1 35); do curl -s -o /dev/null -w '%{http_code}\n' -X DELETE -H 'Content-Type: application/json' -H "X-Forwarded-For: 192.0.2.$i" -d '{}' https://lezwatchtv.app/api/ratings; done | sort | uniq -c
   ```

   Expect 30 answers of `422` and 5 of `429`. The body is empty on purpose, so every
   request fails on shape, and nothing is deleted. The per-address limit is checked
   first, so these still count. 30 is `RATINGS_DELETE_PER_IP`. If you changed it in
   `.env`, use that number plus 5.

   If all 35 are `422`, check (a) first. Then run the burst again from another machine
   before you decide the forwarding is wrong.

   Run from the server, the burst proves nothing unless the host nginx sees a public
   source address. Laravel trusts loopback and private addresses as proxies, so if the
   request arrives from one (`/etc/hosts` resolving the name locally, a hairpin NAT, or
   another private proxy), it skips that hop and uses the forged value. Then 35 x `422`
   from the server is inconclusive.

   The burst uses up the delete allowance for that machine's public address for the
   hour, and a real delete from the same address gets `429` until the hour ends. Run it
   once, and wait an hour before running it again.

   Use only `192.0.2.x` and `203.0.113.x` as forged values. They are reserved for
   documentation and belong to nobody.

   c. Check that the app's own nginx doesn't log the ratings paths. Make one request:

   ```bash
   curl -s -o /dev/null https://lezwatchtv.app/api/enroll/challenge
   ```

   Then read the app nginx's log:

   ```bash
   cd /path/to/pwa && docker compose -f compose.yaml logs --tail 20 web
   ```

   There must be no line for `/api/enroll`, `/api/ratings` or `/api/usage`, including
   the burst from (b). Other requests, like the page itself, do show. The log has no
   addresses in it.
   Paths with a `%` or a `#`, or under `/index.php/`, aren't logged either.

   d. **Stop the host nginx logging the ratings and usage paths.** Live on
   pwa.lezwatchtv.com since 2026-12-09, with `enroll`, `ratings` and `usage` in the map
   (see [the ratings notes](../privacy/ratings.md#the-web-host) and
   [the usage notes](../privacy/usage.md#the-web-host)). Do this on any new host, and
   check it after changing the site's nginx file. Without it, the host's access log
   records the real address, the path and the time of every vote, usage ping and error
   count. A vote's `signed_at` is kept to the second and is always within 10 minutes
   of when it was sent, so that log and the database could be lined up by time (#132).
   The request body, with the vote, the key, the flags and the kinds, is never logged.

   On a host where the map is live without `usage` (it was added in 0.5.1, #171),
   replace its first line with the one here and reload.

   First see where the site logs today, and in which format:

   ```bash
   sudo nginx -T | grep -n -E 'access_log|log_format'
   ```

   Add this map at the top of `/etc/nginx/sites-available/lezwatchtv.app`, above
   the first `server {`. It's the app nginx's map from `docker/nginx/default.conf`,
   under its own name, since every map name on the host must be unique. It fails
   closed the same way: a path with a `%` or a `#`, or under `/index.php/`, isn't
   logged either.

   ```nginx
   map $request_uri $pwa_ratings_access_log {
       ~^/api/(enroll|ratings|usage)(/|\?|$) 0;
       ~^/index\.php/                         0;
       ~^[^?]*[%#]                            0;
       default                                1;
   }
   ```

   Then, inside **every** `server {` block in that file (the HTTPS one certbot made,
   and the port 80 one that redirects), add one line. Use the path and format the
   first command printed; with nginx's defaults that's:

   ```nginx
   access_log /var/log/nginx/access.log combined if=$pwa_ratings_access_log;
   ```

   A server block with no `access_log` of its own inherits the http-level one, which
   has no `if=`, so a block left out keeps logging the ratings and usage paths.

   Check and reload:

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

   Then make two requests from any machine, and check that neither is in the log.
   The second is an empty usage ping: it is refused with `422` and counts nothing.

   ```bash
   curl -s -o /dev/null https://lezwatchtv.app/api/enroll/challenge
   ```

   ```bash
   curl -s -o /dev/null -X POST https://lezwatchtv.app/api/usage
   ```

   ```bash
   sudo tail -n 20 /var/log/nginx/access.log | grep -c -E '/api/(enroll|ratings|usage)'
   ```

   It should print `0`. Other requests, like the page itself, still show. The error
   log is separate and can still name a path if the app is down. Lines already in
   the log, and its rotated copies, stay until logrotate ages them out.

   If it's ever turned off, update "The web host" in `docs/privacy/ratings.md` and
   `docs/privacy/usage.md` to say so.

9. **Keep Docker's firewall rules through DreamHost's nightly reset.** Every night at
   04:00, DreamHost's own cron (`/etc/cron.d/ndn-iptables`, managed by their Ansible,
   so don't edit it) reloads the firewall from `/var/lib/iptables/base.rules` and
   `my.rules` with `iptables-restore`. That replaces the whole `filter` table, so
   Docker's own chains (`DOCKER`, `DOCKER-FORWARD`, `DOCKER-USER`) disappear.

   Running containers keep working, so nothing looks wrong. The next time a container
   is created, which every deploy does, Docker fails:

   ```text
   failed to set up container networking: … iptables: No chain/target/match by that name.
   ```

   The deploy rolls back, the rollback fails the same way, and the site goes down.

   Docker only builds its chains when the daemon starts. So the fix is a check that
   runs just after DreamHost's: if the chains are gone, restart Docker. With
   `live-restore` on, that restart leaves the containers running.

   **Turn on `live-restore`.** Add it to `/etc/docker/daemon.json`, keeping what's
   there (this server already sets `data-root`):

   ```json
   {
     "data-root": "/home/docker-data",
     "live-restore": true
   }
   ```

   `live-restore` is one of the settings a reload picks up, so this restarts nothing:

   ```bash
   sudo dockerd --validate --config-file /etc/docker/daemon.json && sudo systemctl reload docker
   ```

   ```bash
   docker info --format '{{.LiveRestoreEnabled}}'
   ```

   It should print `true`.

   **Add the check.** Create `/usr/local/sbin/docker-iptables-repair`:

   ```sh
   #!/bin/sh
   # DreamHost's ndn-iptables restore at 04:00 deletes Docker's iptables chains.
   # Docker only rebuilds them when it starts, so restart it if they're gone.
   if iptables -w -n -L DOCKER >/dev/null 2>&1; then
       exit 0
   fi
   logger -t docker-iptables-repair "Docker's iptables chains are gone; restarting docker"
   systemctl restart docker
   ```

   ```bash
   sudo chmod 755 /usr/local/sbin/docker-iptables-repair
   ```

   Then create `/etc/cron.d/docker-iptables-repair` (owned by root, and no dot in the
   name, or cron skips it):

   ```text
   PATH=/usr/sbin:/usr/bin:/sbin:/bin
   5 4 * * * root /usr/local/sbin/docker-iptables-repair
   @reboot root sleep 120 && /usr/local/sbin/docker-iptables-repair
   ```

   The `@reboot` line is there because nothing orders DreamHost's firewall service
   and Docker at boot, so the restore can land after Docker has built its chains.

   **Test it** the way 04:00 hits it. The first command reapplies DreamHost's own
   rules, exactly as their cron does:

   ```bash
   sudo /etc/init.d/ndn-iptables start
   ```

   ```bash
   sudo iptables -w -n -L DOCKER >/dev/null 2>&1 && echo "still there" || echo "gone, as after 04:00"
   ```

   ```bash
   sudo /usr/local/sbin/docker-iptables-repair && docker ps --format '{{.Names}}  {{.Status}}'
   ```

   The containers' "Up" times shouldn't have reset. If they did, `live-restore`
   isn't on. Then recreate a container, which is the step that used to fail:

   ```bash
   cd /path/to/pwa && docker compose -f compose.yaml up -d --force-recreate web && curl -s --retry 10 --retry-connrefused --retry-delay 2 -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8069/up
   ```

   It should print `200`. The retries cover the second or two before nginx in the new
   `web` container is listening. `grep docker-iptables-repair /var/log/syslog` shows each
   night the check had to restart Docker.

   **Why not Docker's nftables backend?** Docker 29 can keep its rules in its own
   nftables table, where `iptables-restore` can't reach them. On this server it can't
   start. Its rules use the nftables `fib` expression, and DreamHost's kernel doesn't
   load `nft_fib` (`modprobe nft_fib` returns without loading it). Every `fib` rule
   fails with `No such file or directory`, and so does Docker. The backend is also
   still experimental in Docker 29.

10. **Set the viewer score secret** (1.0.0, #18). LezWatch.TV reads the ratings totals
   from `GET /api/ratings/aggregates` with a shared secret. Until it's set, the endpoint
   refuses every request, which is safe but means no viewer scores. Make one:

   ```bash
   openssl rand -hex 32
   ```

   Put it in the server's `.env` as `RATINGS_AGGREGATES_SECRET=`, then restart the app
   so `config:cache` picks it up:

   ```bash
   docker compose -f compose.yaml up -d --force-recreate app
   ```

   Give the same value to LezWatch.TV's `wp-config.php` (lwtv-underscores#757 names the
   constant). Keep it out of chat, issues and logs. The path is already left out of the
   host access log by step 8's map, since it starts with `/api/ratings`.

### In GitHub

In **Settings → Environments → New environment**, create **`production`**. Everything
below goes on that environment, not under the repo's **Secrets and variables → Actions**.

1. **Deployment branches and tags:** choose "Selected branches and tags" and add
   `production`. Without this, a workflow on any branch, even one nobody has
   reviewed, can name the environment and read the key.
2. **Required reviewers:** none. The merge after `human-reviewed` is the approval.
3. **Environment secrets → Add environment secret:** exactly one.

   | Name | Value |
   |---|---|
   | `DEPLOY_SSH_KEY` | the whole private key file `lwtv-pwa-deploy` from step 5, from `-----BEGIN OPENSSH PRIVATE KEY-----` to `-----END OPENSSH PRIVATE KEY-----` |

4. **Environment variables → Add environment variable:** these four. They're
   variables, not secrets. None of them is secret, and the workflow reads them only as
   variables (`vars.DEPLOY_HOST` and so on), so a secret with the same name is never
   seen. The deploy then stops with "isn't set on the production environment".

   | Name | Value |
   |---|---|
   | `DEPLOY_HOST` | the server's hostname |
   | `DEPLOY_USER` | the deploy user (the login name; the checkout path lives only in `authorized_keys`) |
   | `DEPLOY_PORT` | the SSH port (`22` if unset) |
   | `DEPLOY_KNOWN_HOSTS` | the `ssh-keyscan` line from step 6 |

To check the setup from your own machine (it shows names, never the secret's value):

```bash
gh api repos/LezWatch/pwa/environments/production --jq .deployment_branch_policy
```

```bash
gh api repos/LezWatch/pwa/environments/production/secrets --jq '[.secrets[].name]'
```

```bash
gh api repos/LezWatch/pwa/environments/production/variables --jq '[.variables[].name]'
```

You want a branch policy that isn't `null`, `["DEPLOY_SSH_KEY"]`, and the four
variable names.

### Test the key, then delete the local copy

From the machine with the private key, offering **only** that key:

```bash
ssh -i lwtv-pwa-deploy -o IdentitiesOnly=yes -p 22 <user>@<server-host> "hello"
```

It should print `deploy: refused: the deploy key only runs "deploy <40-character sha>"`
and exit 2.

If you get a shell instead, the `command=` line isn't being applied to this key.
Without `IdentitiesOnly=yes`, your own agent key could log in first, which would look
the same.

Once it refuses as it should, delete the local private key. GitHub has the only copy
now.

## 3. The first deploy

The first deploy is the 0.0.6 release merge. It ships 0.0.5 and 0.0.6 together.

* **The build is slow the first time.** It pulls the PHP, Composer, Node and nginx
  images, and runs `npm ci`.
* **The first sync is required.** `/api/shows` answers 503 `not_synced` until
  `lwtv:sync` succeeds, so the smoke check also tests that the server can reach
  `lezwatchtv.com`.
* **A stack you set up by hand counts as the previous version.** If a stack is already
  running from an older checkout, a failed deploy rolls back to it. The launcher
  survives, even though that older commit has no `scripts/deploy.sh`.
* **If no stack was running,** there's nothing to roll back to. A failure stops the
  stack, leaves the checkout on the failed commit so you can look, and exits 1.

Watch it in the Actions tab, under **Deploy**. Or run it on the server yourself
(section 4), and the workflow's later run will only check health.

## 4. Deploy by hand

On the server, as the deploy user, in the checkout. Use the launcher: it's there even
when the checked-out commit predates `scripts/deploy.sh`.

```bash
.git/lwtv-deploy/deploy.sh deploy
```

That deploys the tip of `origin/production`, with the same steps and rollback as the
automatic deploy, and prints straight to your terminal. Running it again on the
version that's already deployed only runs the sync and the smoke check, which makes it
a cheap health check.

To re-run the workflow instead, use **Actions → Deploy → Run workflow** on
`production`. A manual run refuses a commit whose CI hasn't passed.

### Pin an older production commit

```bash
.git/lwtv-deploy/deploy.sh deploy <sha> --force-sha
```

* The commit must be on `production`.
* It refuses if the database has migrations that commit doesn't ship. Old code on a
  newer schema is how data gets corrupted. Restore a backup from before those
  migrations first (below), then pin.
* The next merge into `production` deploys the tip again, as usual.

## 5. Roll back by hand

```bash
.git/lwtv-deploy/deploy.sh rollback
```

This undoes the last deploy. It puts back the previous commit and images, and the
pre-deploy database if that deploy ran migrations, then runs the smoke check.

* It keeps only one step back. To go further, pin a commit (section 4).
* A deploy that failed before the switch (a broken build or backup) doesn't use up
  that step. A rollback still goes to the version before the last good deploy.

### Restore a database backup by hand

The backups are on the `lwtv-data` volume. List them:

```bash
docker compose -f compose.yaml run --rm --no-deps -T -u www-data --entrypoint ls app -l /var/www/html/database/data/backups
```

Stop the stack, then copy one into place. Do it as `www-data`, and remove the WAL files
first:

```bash
docker compose -f compose.yaml stop app web scheduler
```

```bash
docker compose -f compose.yaml run --rm --no-deps -T -u www-data --entrypoint sh app -c 'd=/var/www/html/database/data; rm -f "$d/database.sqlite-wal" "$d/database.sqlite-shm"; cp "$d/backups/pre-<sha>.sqlite" "$d/database.sqlite"'
```

Then pin the commit that matches that schema (section 4), or start the stack again with
`docker compose -f compose.yaml up -d`.

**Always pass `-u www-data` and `--entrypoint`.**

* Without `-u www-data`, root ends up owning the database or its WAL files, and the app
  fails with "readonly database".
* Without `--entrypoint`, the image's entrypoint runs and migrates the database before
  your command does.

## 6. Troubleshooting by symptom

Every run's full log is in `.git/lwtv-deploy/runs/` on the server, even when the
Actions log was cut short.

| What you see | What it means | What to do |
|---|---|---|
| `Host key verification failed` | `DEPLOY_KNOWN_HOSTS` doesn't match the server. | If you changed the server's host key on purpose, redo step 6 of the setup. If you didn't, stop and find out why. |
| `Permission denied (publickey)` | The user isn't allowed SSH, the key isn't in `authorized_keys`, or the secret is wrong. | On DreamHost, check SSH is on for the user itself, not just the server (setup step 1). Then check the `command=` line and the secret. |
| `…/.git/lwtv-deploy/deploy.sh: No such file or directory` | The launcher isn't installed. | Do setup step 4. |
| `isn't set on the production environment` | A variable or the secret is missing. | Add it in the environment (section 2). |
| `permission denied while trying to connect to the docker …` | The deploy user isn't in the `docker` group, it joined after its session started, or the socket's group isn't `docker`. | Run `id` (it should list `docker`) and `ls -l /var/run/docker.sock` (it should read `root docker`), then do the `docker` group part of setup step 1. |
| `deploy: refused: …` | Something sent a request other than `deploy <sha>`. | The workflow never does that. If you didn't, look at who did. |
| `deploy: another deploy is running` | A deploy is already holding the lock. | Wait for it, then re-run. |
| `deploy: superseded: …` (green) | A newer push to `production` is queued and will deploy. | Nothing to do. |
| `deploy: working tree is not clean` | Someone edited files in the checkout. | Run `git status` on the server, and move the changes out. `.env` and `secrets/` are ignored and fine. |
| `deploy: couldn't read the database's migrations; nothing changed` | The app image couldn't be run to read the database. | Run `docker compose -f compose.yaml ps` and `logs app`. Nothing was touched. |
| `deploy: build failed; the running version was not touched` | The image build broke. | The old version still serves. Fix it in a PR. |
| `iptables: No chain/target/match by that name` | DreamHost's 04:00 firewall restore deleted Docker's chains, and the repair check hasn't run since. | Run `sudo /usr/local/sbin/docker-iptables-repair`, then deploy again. If the check isn't installed, do setup step 9. |
| `app` is unhealthy after you ran `docker compose up` by hand | `compose.override.yaml`, the local-dev file, was loaded on top. | Run it again as `docker compose -f compose.yaml up -d` (setup step 2). |
| `deploy: not healthy after 180s` | `app` or `web` never became healthy. It rolled back. | Run `docker compose -f compose.yaml logs app web`. |
| `deploy: smoke check: …` | The new version answered wrongly. It rolled back. | The line says which request failed. A 503 on `/api/shows` means no sync has succeeded yet. |
| `deploy: the backup pre-<sha>.sqlite is missing or unreadable` | It couldn't roll back the schema, so it left the failed version running rather than take the site down. | Restore a backup by hand and pin (sections 4 and 5), or fix forward. |
| `deploy: first deploy failed; nothing to roll back to` | The first deploy failed, so the stack is stopped. | Look at the logs, fix it, and run `.git/lwtv-deploy/deploy.sh deploy`. |
| `deploy: the previous version … did not come back healthy` | The rollback itself failed. | The site is down. Look now: run `docker compose -f compose.yaml ps` and `logs`. |
| `deploy: the deploy process … ended without a result` | The detached deploy died, for example after a reboot. | Read its run log, then deploy again. |
| `CI hasn't passed on <sha>` | A manual run was started on a red or unfinished commit. | Wait for CI, or fix it. |
| The admin answers 500, but the public site works | Most likely `APP_KEY` isn't set. | Check `.env`, then run `docker compose -f compose.yaml up -d --force-recreate app`. The real error is in `storage/logs/laravel.log` inside `app`. |
| Red **Public check**, green **Deploy** | The app is up on 127.0.0.1, but the public URL fails. | Check the host nginx, TLS and DNS (setup step 8). `sudo nginx -t` and `sudo certbot certificates` are good first checks. |

## 7. Rotate the deploy key

1. Make a new key (setup step 5) and add its `authorized_keys` line next to the old one.
2. Replace `DEPLOY_SSH_KEY` in the `production` environment.
3. Run **Actions → Deploy → Run workflow**. A deploy of what's already running is only
   a health check.
4. Delete the old line from `authorized_keys`.

## 8. What a leaked key can do

With the private key, someone can:

* Make the server deploy the current tip of `production`. The code there is public
  and merged, but the server doesn't check CI, so it could be a tip whose CI failed.
* Do that over and over. When the tip fails its smoke check, each attempt costs a
  build, 30–90 seconds of 502s, a rollback, and possibly a database restore.
* When the tip is already running, all they get is a health check.

They can't:

* Get a shell, forward ports, or run any other command. The forced command and
  `restrict` prevent that.
* Choose what gets deployed. The server fetches `production` itself and refuses any
  other commit over SSH.
* Pin an older commit or roll back. `--force-sha` and `rollback` only work on the
  server.

If the key leaks, delete its `authorized_keys` line first, then rotate it (section 7).

## 9. Move from pwa.lezwatchtv.com

The app was at `https://pwa.lezwatchtv.com` until 1.3.0. Its address is now
`https://lezwatchtv.app`. For a while both addresses serve the app, and the app on the
old one shows people how to move. Then the old address answers every request with a
`301` to the same path on the new one. These steps move a server that runs the old
setup. Do them in this order: the deploy checks `https://lezwatchtv.app/up`, so the new
address must work before the release that changes the check is merged.

**Why there's a notice first.** A browser keeps each address's data apart, so the move
can't take anything with it: the setup choices, likes, ratings key and offline copy
stay on the old address. A backup can carry them across, but only while the old
address still serves the app. So from 1.3.0, the app on `pwa.lezwatchtv.com`
(`resources/js/app/move.ts`):

* sends anyone who hasn't finished setup straight to the same page on the new
  address, since they have nothing to move;
* shows everyone else a "We've moved" notice above every screen. Its **How to move**
  sheet saves a backup, then says to open the new address, add it to the Home Screen
  again, and restore the backup in setup.

The notice can't be dismissed. Once the redirect is in, the app never loads on the old
address again, so nobody sees the notice after that. Leave the notice up long enough
for people to open the app: at least four weeks after 1.3.0 ships (step 6).

**After the redirect.** An installed app keeps opening the old address. When it's
online, the old service worker loads the page from the network, gets the redirect,
and the new address opens in a browser view inside the installed app. Installing
again from `https://lezwatchtv.app` fixes that. Offline, the old install still opens
its cached copy, and its data stops updating.

The old service worker stays on those phones. A browser won't follow a redirect
when it checks `/sw.js` for an update, so it can't be replaced or removed. It only
answers on the old address, and only when offline, so leave it.

1. **DNS.** Point `lezwatchtv.app` (an `A` record, and `AAAA` if the server has
   IPv6) at the server. Check it from the server before going on:

   ```bash
   dig +short lezwatchtv.app
   ```

2. **Serve both addresses for now.** In `/etc/nginx/sites-available/pwa.lezwatchtv.com`,
   change `server_name` in both blocks, the HTTPS one and the port 80 one, to:

   ```nginx
   server_name pwa.lezwatchtv.com lezwatchtv.app;
   ```

   Reload, then add the new name to the certificate. Certbot keeps the certificate's
   name, so the files stay where they are:

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

   ```bash
   sudo certbot --nginx --expand -d pwa.lezwatchtv.com -d lezwatchtv.app
   ```

   `.app` is on every browser's HSTS preload list, so browsers only load it over
   HTTPS. Until certbot is done, a browser shows a certificate error on it. Certbot
   checks the name over port 80 itself, so the preload list doesn't stop it.

   Check: `curl -fsS -o /dev/null -w '%{http_code}\n' https://lezwatchtv.app/up`
   prints `200`.

3. **Google sign-in.** In the Google Cloud console, under **Google Auth Platform →
   Clients → LWTV PWA admin**, add `https://lezwatchtv.app/<ADMIN_PATH>/callback`
   to **Authorized redirect URIs**. Keep the old one until step 7. If **Branding**
   lists authorized domains, add `lezwatchtv.app` there too.

4. **`APP_URL`.** In the checkout's `.env`, set:

   ```env
   APP_URL=https://lezwatchtv.app
   ```

   Then recreate `app`, so `config:cache` picks it up:

   ```bash
   docker compose -f compose.yaml up -d --force-recreate app
   ```

   Sign in to the admin at `https://lezwatchtv.app/<ADMIN_PATH>/login` to check it.
   From now on the admin works only on the new address: its Google callback and its
   cookie are built from `APP_URL`.

5. **Merge the 1.3.0 release.** Its deploy checks `https://lezwatchtv.app/up`, and it
   turns on the notice on the old address. Check it: open `https://pwa.lezwatchtv.com`
   on a device where setup is done, and the "We've moved" notice shows. On a device
   where it isn't, the page goes to `https://lezwatchtv.app` instead.

   Leave both addresses serving the app for at least four weeks, so people see the
   notice. The admin's usage page can't tell the two addresses apart, so there's no
   count of who's left; pick the date and say it in the release notes.

6. **Redirect the old address,** once the notice has been up for four weeks. The site file ends up with the map and three
   server blocks: port 80 for both names, HTTPS for the app on `lezwatchtv.app`
   only, and HTTPS for `pwa.lezwatchtv.com` that only redirects. Every block keeps
   the ratings `access_log` line: an old install's votes and usage pings still reach
   the old address, and the redirect must not log them either.

   Replace the port 80 block with this one. It sends both names straight to the new
   address over HTTPS, in one hop. Delete certbot's two `if ($host = ...)` blocks:
   they run before the final `return`, so leaving them in sends `http://pwa...` to
   `https://pwa...` first. Renewals don't need them; `certbot --nginx` adds its own
   config for the challenge.

   ```nginx
   server {
       listen 80;
       listen [::]:80;
       server_name pwa.lezwatchtv.com lezwatchtv.app;

       access_log /var/log/nginx/access.log combined if=$pwa_ratings_access_log;

       return 301 https://lezwatchtv.app$request_uri;
   }
   ```

   In the HTTPS block with the `location /` and `proxy_pass`, change `server_name` to:

   ```nginx
   server_name lezwatchtv.app;
   ```

   Then add this block at the end of the file. It uses the same certificate, which
   covers both names. Copy the certificate lines from the app's HTTPS block, along
   with any `include` or `ssl_dhparam` lines certbot put there:

   ```nginx
   server {
       listen 443 ssl;
       listen [::]:443 ssl;
       http2 on;
       server_name pwa.lezwatchtv.com;
       ssl_certificate /etc/letsencrypt/live/pwa.lezwatchtv.com/fullchain.pem;
       ssl_certificate_key /etc/letsencrypt/live/pwa.lezwatchtv.com/privkey.pem;

       access_log /var/log/nginx/access.log combined if=$pwa_ratings_access_log;

       return 301 https://lezwatchtv.app$request_uri;
   }
   ```

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

   Check both schemes on the old address, and the app on the new one:

   ```bash
   curl -sI https://pwa.lezwatchtv.com/show/1 | grep -i -E '^(HTTP|location)'
   ```

   ```bash
   curl -sI http://pwa.lezwatchtv.com/show/1 | grep -i -E '^(HTTP|location)'
   ```

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' https://lezwatchtv.app/up
   ```

   The first two each print a `301` and `location: https://lezwatchtv.app/show/1`,
   and the last prints `200`.

7. **Remove the old callback.** Once the admin has worked on the new address for a
   day, delete `https://pwa.lezwatchtv.com/<ADMIN_PATH>/callback` from the Google
   client.

Keep the redirect, and keep `pwa.lezwatchtv.com` on the certificate, for as long as
old links and installs might be out there. Removing it breaks them with a
certificate error, not a redirect.
