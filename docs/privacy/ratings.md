# Ratings and privacy

This is what the LezWatch.TV app's ratings service stores, how long it keeps it, and what it logs. It is written for anyone reading the public repository.

Ratings are anonymous. There are no accounts and no sign-in. Your phone makes a key pair, and the server only ever sees the public half.

## What is stored

Two tables, and nothing else.

`rating_keys` has one row per phone that has rated:

| Column | What it holds |
|---|---|
| `id` | A number the server counts up |
| `public_key` | The phone's public key (never the private half) |
| `enrolled_at` | When the key was first added |

`ratings` has one row per phone and show:

| Column | What it holds |
|---|---|
| `rating_key_id` | Which key voted |
| `show_id` | Which show |
| `stars` | 1 to 5 |
| `signed_at` | The time the phone signed the vote, used to ignore older votes |
| `updated_at` | When the server last saved it |

A phone has one current vote per show. Voting again replaces the old vote. Past votes are not kept.

## What is not stored

No IP address, user agent, name, email, account, device ID or enrolment address. No history of past votes, and no date of the last vote.

## How long it is kept

Votes and keys stay until the phone deletes them with "Delete my data", whatever their age. When a phone deletes its key, its votes are deleted with it at once.

Deleted rows also sit in database backups. The backups follow the deploy backups in [the deploy runbook](../runbooks/deploy.md), so a deleted vote leaves the backups as those backups age out.

Restoring a database backup (a rollback, a failed deploy, or a manual restore) brings back any keys and votes that were deleted after that backup was taken.

If a show is removed from the catalogue, its votes are kept and come back if the show does. Only shows in the catalogue are counted.

## Logging

Laravel writes nothing per request for ratings. The host nginx access log on the server does keep request paths and addresses. That log is separate from the app, and it stays as it is for now. The app's own nginx log change comes in a later release.

The stored times (`enrolled_at`, `updated_at` and `signed_at`) are kept to the second. Until the host nginx log changes, whoever runs the server could match a vote to an address by its time.

<!-- Task 12 extends this section: the app's nginx, rate-limit keys and the host log. -->
