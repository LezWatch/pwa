# Ratings API v1

The anonymous ratings service: a phone enrolls a key, then sends signed votes.
It was written for the rate sheet (#10) and the first-rating check (#11), which
are built on it in `resources/js/app/rating/RateSheet.tsx`. The design is in
`docs/superpowers/specs/2026-12-04-ratings-service-design.md`. The client
module is `resources/js/store/ratings.ts`.

**Jump to:**

* [Formats](#1-formats) ·
* [Canonical strings](#2-canonical-strings) ·
* [Endpoints](#3-endpoints) ·
* [Errors](#4-errors) ·
* [Clock skew and the Date header](#5-clock-skew-and-the-date-header) ·
* [The same-second rule](#6-the-same-second-rule) ·
* [The puzzle](#7-the-puzzle) ·
* [Rate limits](#8-rate-limits) ·
* [The client module](#9-the-client-module)

All routes are under `/api`, take and return JSON, and use no cookies or
sessions. A request body must be a JSON object. Extra fields are ignored.
Every error is `{"error": "<code>"}`.

Every example below uses the public test key from
`tests/Fixtures/ratings/vectors.json`. It comes from a published test seed. It
is not a real person's key, and the token is fake: it has the right shape, but
no server issued it.

---

## 1. Formats

* **Public key:** the raw 32-byte Ed25519 key, as base64url. That is 43
  characters. The client has it as `identity.publicKeyRaw`.
* **Signature:** 64 bytes, as base64url. That is 86 characters.
* **Timestamp:** whole seconds since the epoch, as a JSON integer.
* **base64url** is RFC 4648 section 5 with no padding. The alphabet is
  `A-Z a-z 0-9 - _`. The server is strict: a `=`, a `+` or `/`, a wrong length,
  or a spelling that is not the canonical one (the spare low bits of the last
  character are not zero) is rejected as `invalid_request`.
* **Numbers are real JSON types.** `showId` and `stars` must be integers.
  `1.0` and `"1"` fail. `counter` is the opposite: it is a JSON *string* of
  decimal digits, with no sign and no leading zero, at most 16 digits.

| Field | Rule |
|---|---|
| `publicKey` | base64url, decodes to 32 bytes |
| `signature` | base64url, decodes to 64 bytes |
| `token` | string, at most 256 characters |
| `counter` | string, `0` or 1 to 16 digits with no leading zero |
| `showId` | integer, 1 or more |
| `stars` | integer, 1 to 5 |
| `timestamp` | integer, 0 or more |

The phone shows `stars` as faces, not numbers: 1 Hate, 2 Dislike, 3 Meh, 4 Like, 5 Love. It shows the average as the nearest face, with .5 rounding up. The wire field keeps the name `stars`. See `docs/superpowers/specs/2026-12-04-rating-faces-design.md`.

## 2. Canonical strings

A signature covers one of these strings, as UTF-8 bytes. The prefix stops a
signature made for one purpose from being replayed as another.

| Purpose | String |
|---|---|
| Enroll | `lwtv-enroll:v1:{token}:{publicKey}` |
| Vote | `lwtv-rating:v1:{showId}:{stars}:{timestamp}` |
| Withdraw | `lwtv-withdraw:v1:{showId}:{timestamp}` |
| Delete | `lwtv-delete:v1:{publicKey}:{timestamp}` |

The vote and withdraw strings have no key in them. The server checks them against the key the
request names, and that key must be enrolled.

Tests check that a signature verifies. They never compare signature bytes,
because Safari signs differently (WebKit bug 262499).

---

## 3. Endpoints

### `GET /api/enroll/challenge`

Asks for a puzzle. It takes no body. It answers 200 with
`Cache-Control: no-store`.

```json
{
  "token": "v1.1796342400.8.AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "difficulty": 8
}
```

A real answer says `"difficulty": 18`, and the token's third field says 18
too. The example shows the fixture token, which says 8. See
[the puzzle](#7-the-puzzle).

### `POST /api/enroll`

Enrolls a key. The signature proves the phone holds the private key. The
counter proves it paid for the key.

```json
{
  "publicKey": "A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg",
  "token": "v1.1796342400.8.AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "counter": "61",
  "signature": "PyjnZxvYug1yTsi8kOp2CNOuyJmAA9u7RkdnfTf9RpkOxHpbdJP4Qkz733_9Fieu4nU9zDjt4Cr3_jfZkUTaBQ"
}
```

The signature is over
`lwtv-enroll:v1:{token}:{publicKey}`.

* **201** `{"enrolled": true}`: a new key.
* **200** `{"enrolled": true}`: the key was already enrolled. A retry, or a
  restored backup, lands here. Treat 200 and 201 the same.

The server checks, in this order: the IP limit, the body's shape, the token
and the puzzle (both give `bad_challenge`), the signature, then it stores the
key. It stores the key and the time it enrolled, nothing else.

A token can be sent again until it expires, but only with the key it was
solved for. That key is already enrolled, so nothing is gained and nothing is
tracked.

### `POST /api/ratings`

Sends one vote.

```json
{
  "showId": 1,
  "stars": 4,
  "timestamp": 1796342400,
  "publicKey": "A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg",
  "signature": "bNC4ACyo6t9jaL9QrWhspv9FuAm6Q1AJn6Vpb3tfsbCBsGskCOg8_n1oMSdUIAgQ9vJecPuxakgOfS1KsWL7BQ"
}
```

The signature is over `lwtv-rating:v1:1:4:1796342400`. That timestamp is just
an example. A real one has to be within the window of the server's clock.

The server checks, in this order: the per-address limit, the shape, that the
key is enrolled, the signature, the timestamp window, the per-key limit, and
that the show exists. The per-key limit comes after the signature and the window
so nobody can use up a key's allowance with bad signatures or replayed old votes. Then it compares the vote
with the one stored for this key and show:

| Stored vote | Result |
|---|---|
| none | saved: 200 `{"saved": true}` |
| older timestamp (a vote or a withdrawal) | replaced: 200 `{"saved": true}` |
| same timestamp, same stars | a resend: 200 `{"saved": true, "duplicate": true}` |
| same timestamp, other stars | 409 `stale_timestamp` |
| newer timestamp | 409 `stale_timestamp` |

Each key has one current vote per show. The old vote is overwritten, not
kept. A show id that is not in the catalogue is `unknown_show`.

The phone signs a vote when it sends it, not when the person taps a star.

### `POST /api/ratings/withdraw`

Takes back this key's vote for one show. The app calls it when someone un-marks
a show they rated as watched.

```json
{
  "showId": 1,
  "timestamp": 1796342400,
  "publicKey": "A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg",
  "signature": "<86 characters of base64url>"
}
```

The signature is over `lwtv-withdraw:v1:{showId}:{timestamp}`. The checks are a
vote's, in the same order, without the show check: a show gone from the
catalogue can still have a vote to take back. It counts against the same
per-address and per-key vote limits.

The server doesn't delete the row. It clears the stars and keeps the
withdrawal's timestamp, so the newer-wins rule applies as it does to votes:

| Stored row | Result |
|---|---|
| none | marked: 200 `{"withdrawn": true}` |
| older timestamp | withdrawn: 200 `{"withdrawn": true}` |
| same timestamp, already withdrawn | a resend: 200 `{"withdrawn": true, "duplicate": true}` |
| same timestamp, a vote | 409 `stale_timestamp` |
| newer timestamp | 409 `stale_timestamp` |

Keeping the timestamp is what stops an older vote, replayed inside the window,
from bringing the vote back. It gets `stale_timestamp`. A newer vote replaces
the withdrawal as usual. A key with no vote for the show still gets the marker,
which also beats a vote signed earlier that has yet to arrive. A withdrawn row
counts as no vote. "Delete my data" removes these rows with the rest.

Its errors are a vote's, less `unknown_show`. An `unknown_key` here means the
key has no votes at all, so the client treats it as done and does not enroll.

### `DELETE /api/ratings`

Deletes a key and every vote it signed. This is what "Delete my data" calls.

```json
{
  "publicKey": "A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg",
  "timestamp": 1796342400,
  "signature": "<86 characters of base64url>"
}
```

The signature is over `lwtv-delete:v1:{publicKey}:{timestamp}`. As with a
vote, the timestamp must be within the window of the server's clock.

The server checks, in this order: the per-address limit, the shape, the
signature, then the window. Then it deletes the votes and the key in one
transaction, and clears the key's vote counter (the `votes_per_key` count, which
is keyed by a hash of the public key). It does not look the key up first.

* **200** `{"deleted": true}`: the key and its votes are gone.

It answers 200 for a key that was never enrolled and for one that was already
deleted. The signature is checked against the key in the request, so only
someone holding the private key gets that far, but the answer never says
whether the key existed. A phone whose first delete reached the server but lost
the reply can send it again and get the same 200.

The delete is real. There is no soft delete and no record that it happened.
Backups made earlier still hold the rows until they age out (see
`docs/privacy/ratings.md`).

The errors it can return:

| Status | Code | When |
|---|---|---|
| 429 | `too_many_requests` | The address is past `RATINGS_DELETE_PER_IP` |
| 422 | `invalid_request` | The body is not a JSON object, or a field is missing or the wrong shape |
| 401 | `invalid_signature` | The signature does not verify for that key and timestamp |
| 409 | `clock_skew` | The timestamp is outside the window |

There is no `unknown_key` here. Every request that reaches the limit check
counts against the address's allowance, including one that then fails on shape
or signature, because the limit is checked first.

### `GET /api/ratings/aggregates`

Totals per show, for LezWatch.TV's weekly viewer score ingest
(LezWatch/lwtv-underscores#757). Phones never call it: they read
`viewer_score` and `viewer_votes` from the catalogue, which WordPress fills
from this. Design: `docs/superpowers/specs/2026-12-18-ratings-aggregates-design.md`.

The caller sends `Authorization: Bearer <RATINGS_AGGREGATES_SECRET>`. A missing
or wrong secret, or an empty `RATINGS_AGGREGATES_SECRET`, gets **401** with an
empty body. There is no rate limit and no body to check.

* **200**:

```json
{
  "schema_version": 1,
  "generated_at": "2026-12-20T03:04:05Z",
  "floor": 5,
  "shows": [
    { "show_id": 1234, "votes": 12, "average": 3.92, "low": 2, "high": 8, "controversial": false }
  ]
}
```

| Field | Meaning |
|---|---|
| `floor` | The fewest current votes a listed show has. Never below 5. |
| `shows` | Sorted by `show_id`. A show that isn't listed has fewer than `floor` votes, or none. |
| `votes` | Current votes. A withdrawn vote doesn't count. |
| `average` | The mean of `stars`, rounded to 2 places. Always written with a decimal point. |
| `low`, `high` | How many votes are 1–2 (Hate, Dislike) and 4–5 (Like, Love). A 3 counts in neither. |
| `controversial` | At least 30% of `votes` are low **and** at least 30% are high. For editors only: it never goes into the catalogue. |

The response holds nothing per key or per vote, and no times other than
`generated_at`. A show missing from the list should lose its viewer score on
the website, since that's how a show that fell below the floor (after "Delete
my data", say) shows up.

WordPress applies its own "Minimum viewer ratings" setting on top of `floor`
(default 10). This endpoint only guarantees the floor of 5.

---

## 4. Errors

| Status | Code | Meaning | The client does |
|---|---|---|---|
| 422 | `invalid_request` | The body is not a JSON object, or a field is missing or the wrong type or shape | Does not retry. It is a bug |
| 422 | `unknown_show` | No show has that id | Does not retry |
| 401 | `invalid_signature` | The signature does not verify | Does not retry |
| 401 | `unknown_key` | The key is not enrolled | `sendRating` enrolls once, then sends again |
| 400 | `bad_challenge` | The token is expired, altered or too easy, or the counter does not solve it | `enroll` fetches a new challenge and solves once more |
| 409 | `clock_skew` | The timestamp is outside the window | `sendRating` takes the offset from the response's `Date` and signs again once |
| 409 | `stale_timestamp` | The stored vote for this show is newer, or has the same timestamp with other stars | Does not retry. A newer vote already won |
| 429 | `too_many_requests` | A rate limit | Does not retry on its own. `retryable` is true; wait `retryAfter` seconds |
| 5xx | none | Server trouble | Does not retry on its own. `retryable` is true; back off |
| none | none | No answer: a network error or a timeout | Does not retry on its own. `retryable` is true |
| none | `deleting` | Not from the server. `deleteServerRatings` is running or has finished for this key, in this tab or another | `sendRating` and `enroll` refuse to send. `retryable` is false |

`deleting` is the client's own code. It has `status: null` and is never sent
over the network. See [the client module](#9-the-client-module).

A 429 carries a `Retry-After` header in seconds. It is never less than 1.

The "retries on its own" column is what `ratings.ts` does inside one call.
Anything marked as not retried reaches the caller as a `RatingsApiError`, and
the caller (the outbox in #10) decides. See [the client module](#9-the-client-module).

## 5. Clock skew and the Date header

A vote is signed with a timestamp. The server accepts it when it is within
`RATINGS_WINDOW` seconds of its own clock, 600 by default, either way. A phone
with a wrong clock would fail every vote.

So the client signs with the server's time, not the phone's:

* Every ratings response, success or error, has a `Date` header. The client
  sets `offset = server time - phone time` from it. A missing or unreadable
  `Date` changes nothing.
* It signs with `floor((phone time + offset) / 1000)`.
* The offset is kept in memory only. Nothing about it is stored or sent.
* On `clock_skew` the offset was just updated from that very response, so the
  client signs the vote again once. If that also fails, the error goes to the
  caller.

The first vote of a session has no offset yet, so it uses the phone's clock.
The `GET /api/enroll/challenge` call sets the offset first when the phone had
to enroll.

## 6. The same-second rule

Timestamps are whole seconds, so two votes for one show in the same second
cannot be put in order. The server answers 409 `stale_timestamp` to a second
vote with the same timestamp and different stars.

The client avoids it:

* Votes for one show go one at a time, in the order they were called. Votes
  for different shows do not wait on each other.
* A vote's timestamp must be strictly later than the last one sent for that
  show. If it is not, the client waits until the server's clock reaches the
  next second, then signs.
* A vote that the server did not store (`unknown_key`, `clock_skew`) does not
  count as sent, so it does not hold back the next one.

An exact resend (same timestamp, same stars) is fine. It answers 200 with
`duplicate: true`.

## 7. The puzzle

Enrolling costs a little work, so one person cannot cheaply make many keys.
The server stores nothing for a puzzle.

**Token:** `v1.{expires}.{difficulty}.{nonce}.{mac}`

* `expires`: epoch seconds. A token lasts `RATINGS_CHALLENGE_TTL` seconds, 600
  by default.
* `difficulty`: the number of zero bits to find.
* `nonce`: 16 random bytes, base64url.
* `mac`: HMAC-SHA256 over the first four fields, with a key derived from
  `APP_KEY`, base64url. The client never needs to check it.

The server rejects a token whose MAC is wrong, that has expired, or whose
difficulty is below the current setting.

**Input string:** `lwtv-pow:v1:{token}:{publicKey}:{counter}`

The client finds a `counter` so that the SHA-256 of that string, as UTF-8, has
at least `difficulty` leading zero bits. `counter` is written in decimal. The
client searches up from 0, so it returns the smallest one, but the server
accepts any that solves it. The key is inside the hash, so one solved token
enrolls one key.

**Difficulty:** `RATINGS_POW_BITS`, 18 by default. The server reads the
difficulty from the token, so the client solves for whatever the challenge
says. At 18 bits it takes about 262,000 hashes on average, and the luck of the
draw is wide.

The test fixture has a difficulty-8 case: for the fixture token and key,
counter `61` solves it and `62` does not.

**Solve times**, at difficulty 18:

| Device | Time |
|---|---|
| Desktop Chromium (Mac) | 488 ms median of 5, difficulty 18 |
| iPhone (Safari 27.2, iOS 18.7 user agent) | 1504 ms median of 5 (runs 906, 6271, 605, 3074 and 1504 ms), difficulty 18 |

Solve time varies a lot between challenges, because the number of hashes needed is random. A single solve can take several times the median. Both rows were timed through `__timeSolveForDev` in a Vite dev build.

The target is under about 5 seconds on an iPhone from the last few years. To
measure again, run `__timeSolveForDev()` from `resources/js/store/pow.ts`. In
the dev build's console:

```js
await (await import('/resources/js/store/pow.ts')).__timeSolveForDev()
```

It solves 5 fresh tokens and returns every time and the median. It takes
`(difficulty = 18, runs = 5)`.

The solver runs in a module worker, so the screen stays responsive. If there
is no `Worker`, or it fails, it solves on the main thread and yields now and
then. The time to solve is not part of any request's timeout.

## 8. Rate limits

Every limit is per hour. The counters hold a keyed hash of the address or key,
never the raw value.

A per-address counter hashes the network, not the host:

- An IPv4 address is hashed whole.
- An IPv4-mapped IPv6 address (`::ffff:a.b.c.d`) is treated as the IPv4
  address `a.b.c.d`, so it shares that address's counter.
- An IPv6 address is cut to its /64, the first 64 bits, with the rest set
  to zero. One /64 holds 2^64 addresses, so a client could otherwise rotate
  through fresh addresses and never reach a ceiling. Every address in one
  /64 shares a counter.
- The address is written in canonical form first (`inet_pton`, then
  `inet_ntop`), so `2001:DB8::1` and `2001:0db8:0:0:0:0:0:1` count as one.
- A value that doesn't parse as an address (an empty one, say) is hashed as
  it is. A counter stops counting an hour after its first hit.
The hourly prune (`ratings:prune-limits`) removes expired rows, so a row can
stay in the table for up to about two hours. An over-limit request
gets 429 `too_many_requests` with `Retry-After`.

| Limit | Default | Env name |
|---|---|---|
| Challenges, per address | 60 | `RATINGS_CHALLENGE_PER_IP` |
| Enrollments, per address | 30 | `RATINGS_ENROLL_PER_IP` |
| Votes, per key | 120 | `RATINGS_VOTES_PER_KEY` |
| Votes, per address | 1200 | `RATINGS_VOTES_PER_IP` |
| Deletes, per address | 30 | `RATINGS_DELETE_PER_IP` |

The other settings, from `config/ratings.php`:

| Setting | Default | Env name |
|---|---|---|
| Puzzle difficulty, in bits | 18 | `RATINGS_POW_BITS` |
| Challenge lifetime, seconds | 600 | `RATINGS_CHALLENGE_TTL` |
| Timestamp window, seconds | 600 | `RATINGS_WINDOW` |
| Aggregates secret | empty (refuse all) | `RATINGS_AGGREGATES_SECRET` |
| Aggregates floor, votes | 5 | `RATINGS_AGGREGATES_FLOOR` |
| Controversial share, percent | 30 | none: fixed in `config/ratings.php` |

Values below 1 are raised to 1, and the aggregates floor below 5 is raised to 5. The container runs `config:cache` at start, so
a change needs a restart.

The per-address numbers are flood ceilings, loose on purpose, since many
people share one address. The puzzle does the real work. They only mean
something when the host nginx sets `X-Forwarded-For` itself, with
`$proxy_add_x_forwarded_for` or `$remote_addr` (see `docs/runbooks/deploy.md`).
Without a header set by the host, nginx passes the client's own
`X-Forwarded-For` through, and Laravel trusts the private-range proxy, so a
client could forge its address and slip past the per-address limits. Step 8 of
the deploy runbook ("Check the forwarding") tests a forged header.

---

## 9. The client module

`resources/js/store/ratings.ts`. It is the only module besides `app/data.ts`
that calls `fetch`, and only for these routes. Requests use `cache: 'no-store'`
and a timeout each: 10 seconds for enroll, votes and withdrawals, 5 seconds for the delete.

```ts
enroll(identity: Identity): Promise<void>
sendRating(identity: Identity, showId: number, stars: 1 | 2 | 3 | 4 | 5, options?: SendOptions): Promise<'saved'>
withdrawRating(identity: Identity, showId: number): Promise<'withdrawn'>
deleteServerRatings(identity: Identity): Promise<void>
```

### `enroll`

Fetches a challenge, solves it in the worker, signs the enroll string and
posts it. An already-enrolled key succeeds too.

* One enrollment runs at a time per key. A second call while one is running
  gets the same promise.
* On `bad_challenge` it fetches a new challenge and solves once more. A second
  `bad_challenge` is thrown.
* Nothing else is retried.
* While `deleteServerRatings` runs for the key, a new call rejects with
  `deleting`. An enrollment already under way is aborted if its POST has not
  been sent yet.

### `sendRating`

Signs and sends one vote. It resolves with `'saved'` for both the first save
and a duplicate resend.

* A `showId` that is not a whole number of 1 or more, or `stars` outside 1 to
  5, rejects with a `RangeError` and sends nothing.
* Votes for one show are queued and sent one at a time. A failed vote does
  not block the next. See [the same-second rule](#6-the-same-second-rule).
* Each try is signed at send time, so a resend gets a fresh timestamp.
* On `unknown_key` it calls `enroll`, once, then sends again.
* On `clock_skew` it signs again once, with the corrected clock.
* While `deleteServerRatings` runs for the key, it rejects with `deleting`,
  including a vote that was queued, waiting for a later timestamp or still
  signing when the delete began.
* Anything else is thrown as a `RatingsApiError`.

* `options.onCheck` is called once, as an enrollment starts after
  `unknown_key`. The rate sheet shows the first-rating check (C3) from then on.
* `options.signal` cancels a vote that hasn't been sent: it rejects with
  `cancelled`. It's checked before signing and again just before sending. An
  enrollment already under way finishes anyway, since an enrolled key does no
  harm. The rate sheet aborts it on Cancel or close.

### `withdrawRating`

Signs and sends a withdrawal for one show. It shares that show's queue with
`sendRating`, so a withdrawal sent after a vote is signed later than it.

* A `showId` that is not a whole number of 1 or more rejects with a
  `RangeError` and sends nothing.
* `unknown_key` resolves with `'withdrawn'` and does not enroll: a key the
  server doesn't know has no vote to take back.
* The show screen calls it when a rated show is un-marked as watched, and only
  forgets the rating on the device once it resolves. If it fails, the show stays
  watched and rated.

### `deleteServerRatings`

Signs and sends `DELETE /api/ratings` for this device's key. It resolves when
the server answers `{"deleted": true}`, and otherwise rejects with a
`RatingsApiError`.

* The timeout is 5 seconds, not 10.
* On `clock_skew` it signs again once, with the corrected clock, as a vote does.
* It sets the key's `deleting` state first. From then on `sendRating`, `withdrawRating` and
  `enroll` reject with `deleting`. An enrollment whose POST has not been sent is
  aborted. Then it waits for the queued votes and any enrollment already in
  flight to finish, so none of them can meet `unknown_key` and enroll the key
  again after the delete.
* On success it forgets the vote queues, last-sent timestamps and enrollment,
  and stays in the `deleting` state, because the device is about to be wiped.
* On failure the state is cleared and votes work again, unless an earlier
  delete for the key succeeded: a deleted key stays refused.
* Calls for the same key while one is under way share it, so one DELETE is sent.

Other tabs with the same key are told on the store channel (`lwtv-store`, which
the wipe also uses):

* Before it signs the DELETE, it posts `started` for the key. A tab that hears
  it refuses `sendRating`, `withdrawRating` and `enroll` with `deleting`, wakes
  votes waiting for a later timestamp, and aborts an enrollment whose POST has
  not been sent.
* Requests that tab has already sent are left to finish. A vote that lands
  after the DELETE meets `unknown_key` and can't enroll again. An enroll POST
  that lands after it leaves the key enrolled with no votes.
* On failure it posts `failed`, and the other tabs can vote again. On success
  it posts `done`, and they stay refused until the wipe reloads them.
* A tab that opens or reloads asks the others whether a delete is under way,
  and a tab deleting answers. So a tab opened mid-delete refuses the key too,
  once the answer arrives (a few milliseconds, well before anyone can tap a
  star).

The settings screen calls it through `deleteServerData()` in `app/data.ts`,
which sends nothing when the device has no key. If the delete fails, the
"Delete my data" dialog does not wipe the phone. What it says, and whether it
offers another try, depends on the `RatingsApiError`:

| Error | Message | Buttons |
|---|---|---|
| No answer (`status` null, `retryable` true): a timeout or a network error | "We're sorry, our robots aren't able to confirm your ratings were deleted from our server." ("your rating was" when this device holds exactly one rating; "your rating(s) were" if the count can't be read) | "Try again", "Delete from this phone only" |
| A 429 or a 5xx | "Our robots were unable to delete your ratings right now. Please try again in a minute." | "Try again", "Delete from this phone only" |
| `retryable` false, such as `invalid_signature` or a `clock_skew` that outlived the re-sign | "Our robots were totally unable to delete your ratings. You can delete everything on your phone, and your rating data is totally anonymized so no one will know." | "Delete from this phone only" |

A timeout and a network error look the same to the client, and either may
come after the DELETE reached the server. So the first message doesn't say
nothing was deleted.

### `RatingsApiError`

| Field | Meaning |
|---|---|
| `code` | The server's error code, `'deleting'` or `'cancelled'` (the client's own), or `null` for a network error, a timeout, or a body with no code |
| `status` | The HTTP status, or `null` when no answer came back |
| `retryable` | `true` for a network error, a timeout, a 429 or any 5xx. `false` otherwise |
| `retryAfter` | Seconds a 429 asked you to wait. Only set on a 429 with a readable `Retry-After` |

`retryable` says the same request may work later. It does not mean the module
will retry: it never retries those on its own. The caller waits (`retryAfter`
for a 429, a backoff for the rest) and calls again.

If a 2xx answer has the wrong shape, the error has `code: null`, `status: 200`
and `retryable: false`.

A queued vote that fails with `stale_timestamp` should be dropped: a newer
vote already won.
