# Ratings timing privacy (#132)

Short design. Agreed with Mika on 2026-12-09.

## Why

#132 asks that a vote can't be tied to the address that sent it by its timing. The host nginx log keeps each request's address, path and time. The database keeps each vote's `signed_at` to the second, and the server only accepts a timestamp within `ratings.window` (600 s) of its own clock. So `signed_at` is always close to the moment the vote was sent, and whoever reads both the log and the database can pair them. `enrolled_at` matched against the `POST /api/enroll` line does the same for the key, and through it for every vote that key makes.

## Approaches

1. **A short random delay before each vote is sent (1 to 5 s), in the current rate sheet.** It hides a tight burst a little. It doesn't stop matching by time, since the vote is still signed and stored at the moment it's sent. Dropped.
2. **A stored background queue that sends votes later, with long random delays.** It hides the pattern ("one person rated five shows this evening") from someone who sees only the traffic or the log. It doesn't stop matching by time either. It changes the rate sheet's flow, the first-rating check and `sendRating`'s "signs now" contract, so it needs its own spec. Moved to a follow-up issue.
3. **Stop the host log recording the ratings paths, and round the server's own stored times.** Picked. The log change is the one fix that stops the pairing. Rounding is a cheap backstop for enrollment if the log is ever turned back on.

## Design

- **Host nginx (Mika applies it on the server):** `docs/runbooks/deploy.md` setup step 8d. It's the same fail-closed map as `docker/nginx/default.conf`, with `access_log ... if=` in every `server` block of the site. It changes the 2026-12-04 "not yet" in the ratings service spec once it's live. Until then, the privacy doc keeps saying the log is on.
- **Server:** `rating_keys.enrolled_at` and `ratings.updated_at` are written as the start of the day (UTC). A migration rounds the rows already stored. Nothing reads either column back. `signed_at` is unchanged, because the "newer than" rule needs it to the second.
- **Docs:** `docs/privacy/ratings.md` says what's rounded, that `signed_at` isn't, and that pairing by time stays possible until the host log change is live.

## Non-goals

- The queue (approach 2): a follow-up issue.
- Changing the signed timestamp or the window.
- The minimum vote count before a public score: #18 and lwtv-underscores#757.
