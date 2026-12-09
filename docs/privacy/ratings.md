# Ratings and Privacy

This is what the LezWatch.TV app's ratings service stores, how long it keeps it, and what it logs. It is written for anyone reading the public repository.

## Ratings

Ratings are totally optional and are a way for you to store how much you like (or don't like) a show. There are no accounts and no sign-in. Your phone makes a key pair, and the server only ever sees the public half. This was done intentionally to minimize the risk if someone ever got their hands on our database.

We store the ratings as part of our plan to include the general score of all viewers for a show. If a thousand people love Slo-Pitch, then it would get the 'Loved by fans' marker.

Most importantly: **Ratings are anonymous**.

### What is stored

Two tables, and nothing else.

`rating_keys` has one row per phone that has rated:

| Column | What it holds |
|---|---|
| `id` | A number the server counts up |
| `public_key` | The phone's public key (never the private half) |
| `enrolled_at` | The day the key was first added (the date only, no time) |

`ratings` has one row per phone and show:

| Column | What it holds |
|---|---|
| `rating_key_id` | Which key voted |
| `show_id` | Which show |
| `stars` | 1 to 5, or empty for a vote the phone took back |
| `signed_at` | The time the phone signed the vote or took it back, used to ignore older votes |
| `updated_at` | The day the server last saved it (the date only, no time) |

A phone has one current vote per show. Voting again replaces the old vote. Past votes are not kept.

When someone un-marks a rated show as watched, the phone takes its vote back. The row stays with its stars emptied and the time it was taken back, so an older copy of the vote can't be replayed to bring it back. It says only that this key had a say on this show and took it back; it isn't counted. Rating the show again later replaces it.

### What is not stored

No IP address, user agent, name, email, account, device ID or enrolment address. No history of past votes, and no date of the last vote.

### Your backup file

A backup you export from Settings holds your rating key, private half included, so a restored phone keeps voting as the same key instead of starting over. The file is encrypted with the passphrase you choose. Anyone who has both the file and the passphrase could rate as you, or delete your ratings. The export screen says so. Keep the file somewhere private.

### How long it is kept

Votes and keys stay until the phone deletes them with "Delete my data", whatever their age. When a phone deletes its key, its votes are deleted with it at once.

Deleted rows also sit in database backups. The backups follow the deploy backups in [the deploy runbook](../runbooks/deploy.md), so a deleted vote leaves the backups as those backups age out.

Restoring a database backup (a rollback, a failed deploy, or a manual restore) brings back any keys and votes that were deleted after that backup was taken.

If a show is removed from the catalogue, its votes are kept and come back if the show does. Only shows in the catalogue are counted.

### Logging

#### The app

Laravel writes nothing per request for ratings. A ratings error, such as a bad signature or a rate limit, is returned to the phone and is never reported or logged (`ShouldntReport`). If something unexpected fails, such as a database error, Laravel logs it as it would for any route. Database connections mask query values in those messages, so a key or a vote is not written into one.

#### The app's nginx

The nginx inside the Docker stack does not write an access line for `/api/enroll*` or `/api/ratings*`. It skips them through a map in `docker/nginx/default.conf`. The map fails closed: a path with a `%` or a `#` in it, or one under `/index.php/`, is not logged either, because Laravel would decode those into a ratings path. Its access log leaves out client addresses for everything else.

Its error log is separate, and it can still name a path when an upstream request fails, for example if the app container is down. It holds no vote and no key, because those are in the request body.

#### Rate-limit counters

The limits (see [the API notes](../api/ratings-v1.md#8-rate-limits)) keep a count per address or per key. An IPv4 address counts whole. An IPv6 address counts as its /64 network (the first half of the address), since one home or host usually holds a whole /64. The row is named with a keyed HMAC of that address, network or key, not the value itself. The server's `APP_KEY` makes that hash, and whoever runs the server holds it, so they could test a guess against a counter ("did this address visit?"). They could not read an address out of one.

A counter stops counting an hour after its first hit. An hourly job deletes expired counters, so a row stays for two hours at most. When a phone deletes its data, the counter for its vote limit is cleared at once. A vote already under way when the delete runs can write that counter again just after; the hourly job then removes it as it expires, within about 2 hours.

Database backups made by the deploy leave these counters out. Backups made before this release still hold theirs until they rotate out. The deploy keeps the last 5.

#### The host nginx

The host nginx access log on the server does keep request paths and addresses. That log is separate from the app, and it stays as it is for now. The steps to stop it logging the ratings paths are written down in [the deploy runbook](../runbooks/deploy.md) (setup step 8d), for when that changes.

`enrolled_at` and `updated_at` keep only the day, so they can't be matched to a line in that log. `signed_at` is kept to the second, because the server needs it to tell a newer vote from an older one, and it is always within 10 minutes of when the vote was sent. So until the host nginx log changes, whoever runs the server could match a vote to an address by its `signed_at`. They could also match the key, and so its other votes.
