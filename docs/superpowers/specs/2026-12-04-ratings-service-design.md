# The Ratings Service

**Release:** 0.2.0 (milestone "Ratings service")
**Issues:** #15 (enrollment and signed votes), #16 (one rating per key per show), #19 (delete a device's ratings)
**Earlier design:** #2 (closed as a duplicate of #15; its endpoints and rules are the starting point, corrected below). The client signing format comes from #1.
**Builds on:** the on-device store and its Ed25519 key (0.0.4, `2026-11-24-on-device-storage-design.md`), the Settings delete flow (0.0.10, `2026-12-03-settings-and-backup-design.md`)

**Status:** questions answered by Mika (2026-12-04), waiting on her approval of the whole doc.

## Intent

The app will let people rate shows, and the score has to be one that a coordinated bloc can't easily fake, without the server ever knowing who anyone is. This release builds the server side: a phone enrolls an anonymous key, signs its votes with it, keeps one current vote per show, and can delete everything stored for its key. It's the first time the server takes writes from phones, which is why it has a release of its own (Mika, 2026-12-04).

Nobody can rate yet. The rate sheet (#10) and the aggregates (#18) are 1.0.0. So 0.2.0 ships an API and a client module with no screen that calls them, except "Delete my data", which calls the delete only when a key exists. In 0.2.0 one never does.

## Goals

1. **Enrollment (#15).** A phone asks for a puzzle, solves it, and enrolls its public key. The server stores the key and when it was enrolled, nothing else.
2. **Signed votes (#15, #16).** A vote is a show id, a whole number from 1 to 5 and a timestamp, signed with the enrolled key. Each key has one current vote per show, and a newer vote replaces it.
3. **Delete (#19).** A signed request deletes every vote for the key, and the key itself, for good. Retrying is safe.
4. **Abuse limits that don't identify people.** The puzzle on enrollment, plus loose per-address and per-key rate limits whose counters never hold a raw IP and expire within an hour.
5. **Logs hold nothing extra.** No IP, user agent, key or vote is written to any log the app controls.
6. **A documented client API** in `docs/api/ratings-v1.md`, for #10 and #11 to build on, and a client module in `resources/js/store/` that implements it.
7. **Shared test vectors** that PHPUnit and Vitest both check.

## Non-goals

- The rate sheet (#10), the first-rating check (#11, #17) and the aggregates endpoint (#18). The vote rows are what #18 will compute from, so deleting rows is all #19's "aggregates are recalculated" needs today.
- Any "watched" check on the server. Watched stays on the phone (#16).
- Changing the LWTV show score.
- App Attest or any native-client check.

## Anti-goals (a failure even if it works)

- **The server can tie a vote to a person.** That includes storing an IP or user agent with a key or vote, logging them next to each other, or keeping rate-limit counters keyed on raw IPs.
- **Shared addresses are punished.** People behind one carrier, campus or café address must not lock each other out. Per-address limits are only flood ceilings. The puzzle does the real work.
- **A third-party script.** No Turnstile or hCaptcha. The puzzle runs on our own code.
- **The phone loses the key while the server keeps its votes.** "Delete my data" must not wipe the device after a failed server delete without the person choosing that.
- **A test pins Safari's signature bytes.** WebKit bug 262499: tests check that a signature verifies, never that its bytes match.

## Constraints

- The same Laravel 13 app and SQLite database, in Docker on Mika's server. No new service.
- PHP's `sodium` extension does the Ed25519 verify (it's built into the official `php:8.6-fpm` image). No Composer package for crypto.
- The client is plain TypeScript in `resources/js/store/`, with Web Crypto only. There are no runtime dependencies to add.
- iOS 17 and later, Ed25519 only, no P-256 (decided on #15).
- The `api` middleware group: no session and no cookies.
- **The host nginx has to send `X-Forwarded-For` and `X-Forwarded-Proto`** (`docs/runbooks/deploy.md`, step 8) before per-address limits mean anything. Until it does, every request looks like it comes from the Docker gateway and they all share one ceiling. 0.2.0 has no client that enrolls or votes, so that is harmless now, but the forwarding has to be confirmed before #10 ships.

## Approaches

### The enrollment gate

| Approach | Trade-off |
|---|---|
| Per-address limit only | Simple, but people really do share addresses, so the limit has to be loose, and then anyone with a handful of addresses can mint keys. Turned down by Mika (2026-12-04). |
| Turnstile-style challenge (#2) | Loads Cloudflare's script. That breaks the rule against third-party scripts. |
| **SHA-256 proof-of-work, stateless, plus a loose per-address ceiling (picked by Mika, 2026-12-04)** | Every phone pays for its own key, whoever it shares an address with. The server stores nothing for a challenge and checks the answer with one hash. A GPU farm still has an edge, but there's no attacker yet to justify more. |
| Memory-hard puzzle (Argon2 or scrypt) | Fairer against GPUs, but it needs a bundled WASM library and is hard on older iPhones. |
| A puzzle on every vote | Every rating change becomes slow for real people, and per-key limits already cover vote floods. |

### Where the signature check lives

One `RatingSignature` class verifies a signature over a canonical string with `sodium_crypto_sign_verify_detached`. The controllers build the canonical string themselves, so the formats sit next to the endpoints that use them. (Middleware was considered and turned down: each endpoint signs a different string, so it would be middleware in name only.)

## Design

### Formats

- **Public key:** the raw 32-byte Ed25519 key, base64url with no padding (43 characters). It's `publicKeyRaw` from the store's `identity` record.
- **Signature:** 64 bytes, base64url with no padding (86 characters).
- **Timestamp:** whole seconds since the epoch.
- **Canonical strings,** UTF-8, signed as bytes:

| Purpose | String |
|---|---|
| Enroll | `lwtv-enroll:v1:{token}:{publicKey}` |
| Vote | `lwtv-rating:v1:{showId}:{stars}:{timestamp}` (#1, unchanged) |
| Delete | `lwtv-delete:v1:{publicKey}:{timestamp}` |

The vote string has no key in it. It doesn't need one, because it's verified against the key the request names and that key must be enrolled. The prefixes keep a signature for one purpose from being replayed as another.

### The puzzle

- `GET /api/enroll/challenge` returns `{ "token": "...", "difficulty": 18 }`.
- The token is `v1.{expires}.{difficulty}.{nonce}.{mac}`, where `nonce` is 16 random bytes in base64url and `mac` is HMAC-SHA256 over `v1.{expires}.{difficulty}.{nonce}`. The key is derived from `APP_KEY` (`hash_hmac('sha256', 'lwtv-enroll-challenge', APP_KEY)`). Tokens last 10 minutes. The server stores nothing.
- The phone finds the smallest non-negative integer `counter` where `SHA-256("lwtv-pow:v1:{token}:{publicKey}:{counter}")` begins with at least `difficulty` zero bits. Because the key is inside the hash, one solved token enrolls one key.
- The difficulty comes from `config('ratings.pow_bits')`, default 18 (about 260,000 hashes on average). The builder measures solve time on an iPhone and on a desktop browser, and records it in the API doc. The target is under about 5 seconds on an iPhone from the last few years.
- The solver runs in a Web Worker so the screen stays responsive. It hashes with Web Crypto's `digest`, or a small plain-TypeScript SHA-256 if that measures faster, whichever wins. The worker can be cancelled.

Replays: a token can be submitted again until it expires, but only with the key it was solved for, and that key is already enrolled. Nothing is gained, so nothing is tracked.

### Endpoints

All are under `/api`, take and return JSON, and need no cookies. Errors are `{ "error": "<code>" }` with these codes:

| Status | Code | Meaning | The client should |
|---|---|---|---|
| 422 | `invalid_request` | A field is missing or the wrong shape (stars not 1 to 5, a bad key length) | Not retry. It's a bug |
| 422 | `unknown_show` | No show with that id in the catalogue | Not retry |
| 401 | `invalid_signature` | The signature doesn't verify | Not retry |
| 401 | `unknown_key` | A vote from a key that isn't enrolled | Enroll, then send again |
| 400 | `bad_challenge` | A token that's expired, altered or too easy, or a counter that doesn't solve it | Fetch a new challenge and solve again |
| 409 | `clock_skew` | The timestamp is more than 10 minutes from the server's clock | Correct its clock offset from the response's `Date` header, sign again once (see "Clock skew") |
| 409 | `stale_timestamp` | Older than this key's stored vote for this show | Drop it: a newer vote already won |
| 200 | none (`{ "saved": true, "duplicate": true }`) | The exact vote already stored (same timestamp and stars) | Treat as saved |
| 429 | `too_many_requests` | A rate limit, with `Retry-After` | Wait, then retry |
| 5xx | none | Server trouble | Retry with backoff |

**`GET /api/enroll/challenge`** responds 200 with `{ token, difficulty }`, and `Cache-Control: no-store`.

**`POST /api/enroll`** takes `{ publicKey, token, counter, signature }`. The signature covers the enroll string and proves the phone holds the private key. The checks run in this order: shape, token, puzzle, signature, then storing the key. A key that's already enrolled gets a 200 as well, so a restored backup or a retry just works. A new key gets a 201. Either way the body is `{ "enrolled": true }`.

**`POST /api/ratings`** takes `{ showId, stars, timestamp, publicKey, signature }`. The checks: shape, the key is enrolled, signature, the timestamp is within ±10 minutes of the server clock (else `clock_skew`), and the show exists in `shows`. Then, against the stored vote for this key and show:

- none stored, or the timestamp is newer: upsert, 200 `{ "saved": true }`;
- the same timestamp and the same stars: a resend, 200 `{ "saved": true, "duplicate": true }`;
- the same timestamp with different stars, or an older one: 409 `stale_timestamp`.

The phone signs a vote when it sends it, never when the person taps a star. An outbox (#10) holds the stars and signs again at send time, so a vote queued offline doesn't go stale.

**One second, one vote per show** *(my call, from the builder check).* Timestamps are whole seconds (#1's format), so two votes for one show in the same second can't be ordered. The client sends at most one vote per show at a time, and if the last one it sent for that show had this second's timestamp, it waits for the next second before signing. A same-second, different-stars vote reaching the server is then always a bug or a replay, and 409 is right for it.

**Clock skew** *(my call, from the builder check).* Every response carries `Date`. The client module keeps an offset (server time minus phone time) in memory, set from the first ratings response it sees, and signs with `now + offset`. On `clock_skew` it updates the offset from that response and signs once more. So a phone whose clock is badly wrong still votes and still deletes. Nothing about the offset is stored or sent.

**`DELETE /api/ratings`** takes `{ publicKey, timestamp, signature }`. It verifies the signature against the key in the request, even if that key isn't enrolled, and checks the timestamp is within ±10 minutes (else `clock_skew`, handled as for votes). Then, in one transaction, it deletes the key's votes and the key, and responds 200 with `{ "deleted": true }`. A key that was never enrolled, or is already gone, gets the same 200, so a retry after a lost response succeeds. The deletion is a real `DELETE` with no soft-delete column and no audit row.

A replayed delete, within 10 minutes, could only delete the same key's data again, which the owner had already asked for.

### Rate limits

All of them use Laravel's `RateLimiter`, and all the numbers live in `config/ratings.php`:

| What | Limit (default) |
|---|---|
| Challenges, per address | 60 an hour |
| Enrollments, per address | 30 an hour |
| Votes, per key | 120 an hour |
| Votes, per address | 1,200 an hour |
| Deletes, per address | 30 an hour |

- A limiter key is never a raw IP. It's `hash_hmac('sha256', $ip, <a key derived from APP_KEY>)`, cut to 32 hex characters, with the bucket name in front. The limiter uses its own cache store, `ratings_limits`, on the `database` driver with its own table, not the app's `file` cache. It holds only that hash and a count. An hourly scheduled task deletes its expired rows, because Laravel's stores only drop an expired entry when it's read again *(my call, from the builder check)*. So no counter outlives about two hours on disk.
- The per-address numbers are flood ceilings sized for many people behind one address, not for one person.
- Votes are checked against the per-key limit after the signature verifies, so nobody can use up another key's allowance.

### Data model

Two new tables, by migration:

`rating_keys`
| Column | Type | Note |
|---|---|---|
| `id` | integer, auto-increment | |
| `public_key` | string(43), unique | base64url raw key |
| `enrolled_at` | timestamp | for the retention rule |

`ratings`
| Column | Type | Note |
|---|---|---|
| `rating_key_id` | foreign key to `rating_keys`, cascade on delete | |
| `show_id` | unsigned integer | no foreign key, so a catalogue sync that drops a show never deletes votes |
| `stars` | tiny integer, 1 to 5 | |
| `signed_at` | unsigned integer | the vote's own timestamp, for the "newer than" rule |
| `updated_at` | timestamp | |
| | unique (`rating_key_id`, `show_id`) | one current vote |

The phone shows `stars` as faces, not numbers: 1 Hate, 2 Dislike, 3 Meh, 4 Like, 5 Love. It shows the average as the nearest face, with .5 rounding up. The wire field keeps the name `stars`. See `docs/superpowers/specs/2026-12-04-rating-faces-design.md`.

Nothing else is stored: no IP, user agent, enrolment address or history of past votes. The previous vote is overwritten, not versioned.

### Retention

- Votes and keys stay until the phone deletes them (#19), whatever their age (Mika, 2026-12-04). No "last voted" date is stored.
- A show removed from the catalogue keeps its votes, so they come back if it does. #18 counts only shows in the catalogue.
- Database backups follow the existing deploy backups (`docs/runbooks/deploy.md`). A deleted key's votes are gone from the live database at once, and from backups when those age out. The privacy doc says so.

### Logging

- Laravel writes nothing per request today, and the new code adds nothing. Signature and validation failures are returned, never logged.
- The app's nginx logs every request with the address it sees. After the host nginx change, that's still the Docker gateway, since the app's log format doesn't include `X-Forwarded-For`. Even so, the config turns `access_log` off for `/api/enroll` and `/api/ratings`, so nothing there is logged for those paths at all.
- The host nginx's access log is on Mika's server and does see real addresses, with the path but no body. It stays as it is for now (Mika, 2026-12-04: "not yet"). The privacy doc says so honestly.
- `docs/privacy/ratings.md` records the data model, retention and logging, in plain words, for the public repo.

### Client module

`resources/js/store/ratings.ts`, exported through `store/index.ts`:

```ts
enroll(identity): Promise<void>                 // challenge, solve in a worker, POST
sendRating(identity, showId, stars): Promise<void>   // signs now; enrolls once on unknown_key
deleteServerRatings(identity): Promise<void>    // signed DELETE
class RatingsApiError extends Error { code; retryable: boolean }
```

- It's the one place besides `app/data.ts` that calls `fetch`, and only for these three routes.
- Timeouts: 10 seconds for enroll and votes, 5 seconds for delete. The puzzle's solve time doesn't count toward the timeout.
- `retryable` is true for network errors, timeouts, 429 and 5xx, and false otherwise.

### "Delete my data" (#19)

`deleteServerData()` in `resources/js/app/data.ts` becomes:

1. `getIdentity()`. With no key there's nothing on the server, so it resolves at once. That's every phone in 0.2.0.
2. Otherwise it calls `deleteServerRatings(identity)` with the 5-second timeout and rejects with the `RatingsApiError` on failure.

The dialog (`settings/DeleteDialog.tsx`):

- The body becomes "This removes your filters, watched list and ratings from this device, and deletes your ratings from our server. This cannot be undone." (Approved by Mika, 2026-12-04, with "cannot" rather than "can't".)
- If the server delete fails, the device is not wiped. The dialog shows an error and two choices, "Try again" and "Delete from this phone only" (approved).
- #12's last acceptance box ("requests server-side deletion") is checked off here.

### Test vectors

`tests/Fixtures/ratings/vectors.json` is made once by a Node script in `scripts/` from a fixed test seed, and committed. It holds a public key, then for each canonical string the message and a signature that verifies, plus cases that must fail (a changed byte, a different key, the wrong prefix), and a puzzle case (token, key, a solving counter, and a counter that doesn't solve it).

- PHPUnit checks every case with `sodium`.
- Vitest checks every case with Web Crypto's `verify`. It also signs fresh messages with Web Crypto and checks that they verify, which is the test that matters for Safari.
- Neither compares signature bytes.

The seed is a published test value, never used outside tests, and the file says so.

### Docs

- `docs/api/ratings-v1.md`: the endpoints, formats, error codes, retry rules, puzzle and the measured solve times.
- `docs/privacy/ratings.md`: what's stored, for how long, and what's logged.
- `docs/runbooks/deploy.md`: a way to check that the host nginx forwards the client address.
- The roadmap: 0.2.0 moves to Done when it's released.

## Content-Security-Policy (in 0.2.0, Mika, 2026-12-04)

The storage spec requires a strict CSP before the private key is first used, because any script on this origin can read it. It ships in this release, in its own PR.

- Sent by a global Laravel middleware on every response Laravel makes. That covers the app shell, `/sw.js` (a service worker takes its policy from its own script's response), the API and the admin. A middleware can be checked by a feature test, and nginx config can't. Static files under `/build` are scripts and styles, which a CSP doesn't apply to. The admin may need a looser policy (Google sign-in is a redirect, which should be fine); the builder checks the admin pages. *(Changed from "the app's nginx" while planning.)*
- Starting point: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: <the TMDB image host, if used>; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`. Inline scripts and styles are removed rather than allowed.
- Shipped first as `Content-Security-Policy-Report-Only` on a local build, with every screen walked to find violations, then switched to enforcing in the same PR.
- A feature test checks the header is present with the key directives.

## PRs, in order, each into `release/0.2.0`

0. **Content-Security-Policy:** see above. It goes first so the key code lands under it.
1. **Store votes and keys (#16):** the migrations, models, `config/ratings.php`, the signature class, test vectors, and the privacy doc's data and retention part.
2. **Enrollment and signed votes (#15):** the challenge, enroll and vote endpoints, rate limits, the nginx log change, the client module (without the delete), and `docs/api/ratings-v1.md`.
3. **Delete (#19):** the delete endpoint, `deleteServerRatings`, `deleteServerData()`, the dialog and its tests.

## Left to the builder

- Controller, request and class names, following `app/Http/Controllers` and `app/Catalogue`.
- Whether the puzzle solver uses Web Crypto `digest` or a plain SHA-256, by measurement.
- The test layout, following the existing PHPUnit and Vitest files.
