# Ratings Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship 0.2.0. That's a strict Content-Security-Policy and an anonymous ratings API: puzzle-gated enrollment, signed 1-to-5 votes with one current vote per key and show, and a signed delete. A client module implements the API, and "Delete my data" calls the delete.

**Architecture:** A small `App\Ratings` namespace in the existing Laravel app holds the domain classes (signature check, puzzle, limits, errors), with thin controllers under `/api`. Two SQLite tables hold the data. The rate limiter's counters sit in a separate database cache store that an hourly task prunes. On the phone, `resources/js/store/ratings.ts` signs with the stored Ed25519 key, solves the puzzle in a Web Worker, and corrects for clock skew.

**Tech Stack:** Laravel 13, PHP 8.6 with `sodium`, SQLite, PHPUnit. TypeScript, Web Crypto, Vitest, React.

**Spec:** `docs/superpowers/specs/2026-12-04-ratings-service-design.md`. Read it first. This plan doesn't repeat its rules.

## Global Constraints

- Branches: each PR's branch is cut from `release/0.2.0` and PR'd into it, never into `production`.
- No new Composer or npm runtime dependencies. Ed25519 uses `sodium_crypto_sign_verify_detached` on the server and Web Crypto on the phone.
- Public keys are 43-character base64url, without padding, of the raw 32-byte key. Signatures are 86-character base64url of 64 bytes. Timestamps are whole seconds.
- Canonical strings, exactly: `lwtv-enroll:v1:{token}:{publicKey}`, `lwtv-rating:v1:{showId}:{stars}:{timestamp}`, `lwtv-delete:v1:{publicKey}:{timestamp}`. Puzzle input: `lwtv-pow:v1:{token}:{publicKey}:{counter}`.
- Errors are `{ "error": "<code>" }`. The codes and statuses are the spec's table: `invalid_request` 422, `unknown_show` 422, `invalid_signature` 401, `unknown_key` 401, `bad_challenge` 400, `clock_skew` 409, `stale_timestamp` 409, `too_many_requests` 429 with `Retry-After`.
- The freshness window is ±600 s. A challenge token lasts 600 s. Default difficulty is 18 bits.
- No raw IP, user agent, public key or vote is ever logged or used as a cache key. Limiter keys are `hash_hmac('sha256', $ip, <derived key>)`, cut to 32 hex characters.
- Tests never compare Ed25519 signature bytes, only whether a signature verifies (WebKit 262499).
- Public repo: no personal data in fixtures, examples or logs.
- Copy, exactly: the dialog body is "This removes your filters, watched list and ratings from this device, and deletes your ratings from our server. This cannot be undone." The failure buttons are "Try again" and "Delete from this phone only".
- Checks before each PR: `vendor/bin/pint --test`, `php artisan test`, `npm run typecheck`, `npm test` and `npm run build:assets`, all on the host (CI's order).

## Review Focus

1. **A body that isn't valid JSON, or has fields of the wrong type** (a string `stars`, a float `showId`, a key with padding). It should get 422 `invalid_request`, never a 500 or Laravel's default validation shape. → Task 6, `test_malformed_bodies_get_invalid_request`.
2. **A vote for a show the catalogue sync later drops.** The vote must survive, with no foreign key and no cascade. → Task 2, `test_votes_survive_a_show_leaving_the_catalogue`.
3. **Enrolling the same key twice at the same moment** (two tabs, or a retry racing the first request). Both should succeed, with one row stored and no 500 from the unique index. → Task 6, `test_concurrent_enroll_of_one_key_is_one_row` (insert the row between check and insert using `insertOrIgnore`).
4. **The server clock and the `Date` header.** The client's offset must come from `Date` even when the response is an error. A missing or unparseable header leaves the offset unchanged. → Task 8, `clock offset ignores a missing Date header`.
5. **The worker can't start** (CSP, or an old browser). Enrollment should fall back to solving on the main thread, not hang. → Task 8, `solves without a worker when Worker is undefined`.

---

## PR 0: Content-Security-Policy (branch `claude/0-2-0-csp`)

### Task 1: The CSP middleware

**Files:**
- Create: `app/Http/Middleware/ContentSecurityPolicy.php`
- Modify: `bootstrap/app.php` (append it globally in `withMiddleware`)
- Modify: `config/app.php` (`'csp_report_only' => (bool) env('CSP_REPORT_ONLY', false)`), `.env.example`
- Test: `tests/Feature/ContentSecurityPolicyTest.php`

**Interfaces:** Produces the header on every Laravel response. Nothing calls it.

- [ ] **Step 1: Write the failing tests**
  - `test_app_shell_sends_the_policy`: `GET /` has `Content-Security-Policy`, containing `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `worker-src 'self'` and `connect-src 'self'`, and no `'unsafe-inline'` or `'unsafe-eval'`.
  - `test_service_worker_and_api_send_it_too`: the same header on `GET /sw.js` and `GET /api/shows`. Seed with `FakesCatalogueSource`, as `ShowsEndpointTest` does.
  - `test_report_only_switch`: with `config(['app.csp_report_only' => true])`, the header is `Content-Security-Policy-Report-Only` and the enforcing one is absent.
  - `test_admin_login_sends_it`: set `ADMIN_PATH` as `AdminAccessTest` does, `GET` the login page, and assert the header is present.
- [ ] **Step 2: Run them.** `php artisan test --filter=ContentSecurityPolicyTest`. Expected: FAIL (header missing).
- [ ] **Step 3: Implement `handle(Request $request, Closure $next): Response`.** It sets the policy from the spec's starting point. `img-src 'self' data:` is enough, because the app has no remote images today (`grep '<img' resources/js/app` shows only the bundled logo). Don't overwrite a header a response already set.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Walk every screen under the policy.** Build the assets, run the stack (`docker compose up -d --build`), and with `CSP_REPORT_ONLY=true` open in the Browser pane: setup steps 1 to 4, Home, the filter sheet, Show detail, Settings, Export, Import, the delete dialog, the admin login, and the dashboard after you sign in. Read the console for `Content-Security-Policy` reports. React's `style={{ width }}` in `ui/Progress.tsx` sets CSSOM, which CSP allows. Fix any violation in the code, never by loosening the policy. Then turn report-only off and walk it again, with no errors.
- [ ] **Step 6: Commit.** `feat(security): send a strict Content-Security-Policy on every response`. Note in `CHANGELOG.md` under Unreleased.

---

## PR 1: Store votes and keys, #16 (branch `claude/0-2-0-ratings-store`, from `release/0.2.0` once PR 0 is merged)

### Task 2: Config, tables and models

**Files:**
- Create: `config/ratings.php`
- Create: `database/migrations/2026_12_04_000001_create_rating_keys_table.php` and `..._000002_create_ratings_table.php`
- Create: `app/Models/RatingKey.php`, `app/Models/Rating.php`
- Create: `docs/privacy/ratings.md` (the data model and retention parts)
- Test: `tests/Feature/RatingsSchemaTest.php`

**Interfaces:**
- Produces: `config('ratings.pow_bits')` (int, 18), `ratings.challenge_ttl` (600), `ratings.window` (600), `ratings.limits.{challenge,enroll,delete}_per_ip` (60, 30, 30), `ratings.limits.votes_per_key` (120), `ratings.limits.votes_per_ip` (1200), each per hour and overridable from env (`RATINGS_POW_BITS`, and so on).
- Produces: `RatingKey` (`public_key`, `enrolled_at`; `hasMany(Rating)`; `$timestamps = false`) and `Rating` (`rating_key_id`, `show_id`, `stars`, `signed_at`, `updated_at`; no `created_at`).

- [ ] **Step 1: Write the failing tests**
  - `test_one_vote_per_key_and_show`: a second insert with the same (`rating_key_id`, `show_id`) throws `UniqueConstraintViolationException`.
  - `test_deleting_a_key_deletes_its_votes`: delete the `RatingKey`, and its `Rating` count is 0.
  - `test_votes_survive_a_show_leaving_the_catalogue` (Review Focus 2): create a `Show`, then a vote for it, delete the `Show`, and the vote is still there.
  - `test_tables_hold_nothing_else`: `Schema::getColumnListing` equals exactly the spec's columns for both tables.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Write the migrations, models and config.** Turn on SQLite foreign keys if they aren't already (check `config/database.php`'s `foreign_key_constraints`).
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Write `docs/privacy/ratings.md`.** Cover what's stored (the two tables), what isn't, and the retention rule: kept until the phone deletes them, whatever their age, with deleted rows leaving backups as the backups age out. Say plainly that the host nginx access log keeps request paths and addresses.
- [ ] **Step 6: Commit.** `feat(ratings): add the rating_keys and ratings tables`

### Task 3: Signature check and shared test vectors

**Files:**
- Create: `app/Ratings/Base64Url.php`, `app/Ratings/Signature.php`
- Create: `scripts/make-rating-vectors.mjs`, `tests/Fixtures/ratings/vectors.json` (generated, committed)
- Test: `tests/Unit/RatingSignatureTest.php`

**Interfaces:**
- Produces: `Base64Url::decode(string $s): ?string` (null on bad characters or padding), `Base64Url::encode(string $bytes): string`.
- Produces: `Signature::verify(string $publicKey, string $message, string $signature): bool`. It takes base64url key and signature and never throws: a bad length or bad base64 returns false.
- Produces: `vectors.json` with the shape `{ "note": "...", "seedHex": "...", "publicKey": "...", "valid": [{ "purpose", "message", "signature" }], "invalid": [{ "why", "publicKey", "message", "signature" }], "pow": { "token", "publicKey", "difficulty", "solves": <int>, "fails": <int> } }`.

- [ ] **Step 1: Write the script.** Its seed is the 32 bytes `0x00…0x1f`, and the note says it's a published test value used only in tests. Import the seed with Node's `crypto.createPrivateKey` from PKCS8 DER (prefix `302e020100300506032b657004220420`). Sign one message for each canonical string. Then make an invalid case for each of: one changed message byte, a different key, the enroll signature presented as a rating, and a truncated signature. For `pow`, use a fixed token string at difficulty 8, find the smallest counter that solves it, and pick a counter that doesn't. Write the JSON with `node scripts/make-rating-vectors.mjs > tests/Fixtures/ratings/vectors.json`.
- [ ] **Step 2: Write the failing tests.** `test_every_valid_vector_verifies` and `test_every_invalid_vector_fails`, both looping over the fixture. Also `test_garbage_input_returns_false`: an empty key, a 42-character key, a padded key, and a non-base64 signature.
- [ ] **Step 3: Run them.** Expected: FAIL (class missing).
- [ ] **Step 4: Implement `Signature` and `Base64Url`.**
- [ ] **Step 5: Run them.** Expected: PASS.
- [ ] **Step 6: Commit.** `feat(ratings): verify Ed25519 signatures against shared test vectors`

---

## PR 2: Enrollment and signed votes, #15 (branch `claude/0-2-0-enroll-and-vote`)

### Task 4: The puzzle

**Files:**
- Create: `app/Ratings/Puzzle.php`
- Test: `tests/Unit/RatingPuzzleTest.php`

**Interfaces:**
- Produces: `Puzzle::issue(): array{token: string, difficulty: int}`, `Puzzle::solves(string $token, string $publicKey, string $counter): bool`, and `Puzzle::validToken(string $token): bool` (MAC, expiry, and difficulty ≥ config). All are instance methods, resolved from the container.
- The token is `v1.{expires}.{difficulty}.{nonce}.{mac}`, where the MAC key is `hash_hmac('sha256', 'lwtv-enroll-challenge', config('app.key'), true)` and the MAC is base64url HMAC-SHA256.
- `counter` is a decimal string matching `^(0|[1-9][0-9]{0,15})$`, so there are no leading zeros and no other spellings of the same number.

- [ ] **Step 1: Write the failing tests**
  - `test_issued_token_is_valid_until_it_expires`, using `Carbon::setTestNow`: valid at +599 s, invalid at +601 s.
  - `test_altered_token_is_invalid`: change one character in each of the five fields.
  - `test_token_easier_than_config_is_invalid`: issue at 18 bits, set the config to 20, and the token is invalid.
  - `test_fixture_counter_solves_and_other_does_not`, using `vectors.json` `pow` with `difficulty` set from the fixture.
  - `test_solution_is_bound_to_the_key`: the fixture's solving counter with a different key fails.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement it.** The leading-zero-bit count goes byte by byte over the raw `hash('sha256', …, true)`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ratings): issue and check the enrollment puzzle`

### Task 5: Hashed rate limits and their pruning

**Files:**
- Create: `app/Ratings/Limits.php`, `app/Console/Commands/PruneRatingLimits.php`
- Create: `database/migrations/2026_12_04_000003_create_ratings_limits_table.php` (the same columns as Laravel's `cache` table: `key`, `value`, `expiration`)
- Modify: `config/cache.php` (a `ratings_limits` store on the `database` driver, with `table` `ratings_limits` and no lock table needed), `routes/console.php` (`ratings:prune-limits` hourly)
- Test: `tests/Unit/RatingLimitsTest.php`, `tests/Feature/PruneRatingLimitsTest.php`

**Interfaces:**
- Produces: `Limits::hit(string $bucket, string $subject, int $perHour): void`. It throws `RatingsException('too_many_requests', 429, retryAfter: <seconds>)` when the limit is passed. `$subject` is an IP or a public key, and both are hashed before use.
- Uses the `RatingsException` from Task 6. Create it here with its constructor `(string $code, int $status, ?int $retryAfter = null)`, and Task 6 adds rendering.

- [ ] **Step 1: Write the failing tests**
  - `test_limit_throws_after_the_allowance`: with a limit of 3, the 4th `hit` throws with `retryAfter` between 1 and 3600.
  - `test_no_raw_subject_reaches_the_store`: after a `hit('enroll', '203.0.113.9', 30)`, no row in `ratings_limits` has a `key` containing `203.0.113.9`.
  - `test_buckets_are_independent`: hitting `enroll` doesn't count toward `delete`.
  - `PruneRatingLimitsTest::test_prunes_only_expired_rows`: one expired and one live row, run the command, and only the live one is left.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement them.** Use `RateLimiter` bound to `Cache::store('ratings_limits')` (`new RateLimiter(Cache::store('ratings_limits'))`), with a decay of 3600. The HMAC key is `hash_hmac('sha256', 'lwtv-ratings-limits', config('app.key'), true)`. The prune command is `DB::table('ratings_limits')->where('expiration', '<=', now()->timestamp)->delete()`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ratings): rate limits keyed on hashed addresses, pruned hourly`

### Task 6: Challenge and enroll endpoints

**Files:**
- Create: `app/Ratings/RatingsException.php` (add `render(): JsonResponse`, which sends `Retry-After` when set), `app/Ratings/RatingInput.php`, `app/Http/Controllers/Ratings/EnrollController.php`
- Modify: `routes/api.php`, `docker/nginx/default.conf` (`location ^~ /api/enroll` and `location ^~ /api/ratings` with `access_log off;` and the same `try_files` as `/`)
- Test: `tests/Feature/RatingsEnrollTest.php`

**Interfaces:**
- Produces: `RatingInput::fromRequest(Request $r, array $rules): array`. It reads the raw JSON body and checks each field's type strictly: an int is a JSON integer and not a numeric string, and keys and signatures are the exact lengths and base64url alphabet. Anything else throws `RatingsException('invalid_request', 422)`. The rule names are `key`, `signature`, `token`, `counter`, `show_id` (integer ≥ 1), `stars` (integer 1 to 5) and `timestamp` (integer ≥ 0).
- Routes: `GET /api/enroll/challenge` → `EnrollController@challenge`; `POST /api/enroll` → `EnrollController@enroll`.

- [ ] **Step 1: Write the failing tests.** A helper signs with `sodium_crypto_sign_detached`, using a keypair from `sodium_crypto_sign_seed_keypair` with the fixture's seed, and solves the puzzle by brute force with `config(['ratings.pow_bits' => 4])`.
  - `test_challenge_returns_token_and_difficulty_uncached`: 200, with `Cache-Control` containing `no-store`.
  - `test_enroll_new_key_is_201_and_stores_only_the_key`: 201 `{"enrolled":true}`, one `rating_keys` row with that `public_key`.
  - `test_enroll_known_key_is_200`.
  - `test_concurrent_enroll_of_one_key_is_one_row` (Review Focus 3): with the row inserted before the request, the response is 200 and there's still one row.
  - `test_bad_challenge_cases`: an expired token, an altered token, and a non-solving counter each give 400 `bad_challenge`.
  - `test_wrong_signature_is_401`: signed by another key.
  - `test_malformed_bodies_get_invalid_request` (Review Focus 1): a non-JSON body, `counter` as an int, a padded key, a missing field. Each is 422 `{"error":"invalid_request"}` and nothing else in the body.
  - `test_enroll_per_ip_limit`: with `ratings.limits.enroll_per_ip` set to 2, the 3rd is 429 with `Retry-After`.
  - `test_nothing_is_logged`: `Log::spy()`, send one failing and one passing request, and `Log::shouldNotHaveReceived` any level.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement it.** Enroll runs the checks in the spec's order: shape, token, puzzle, signature. The limit check goes first, before any crypto. Store with `RatingKey::query()->insertOrIgnore([...])`, and choose 201 or 200 by its return count.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ratings): enroll an anonymous key behind the puzzle`

### Task 7: The vote endpoint

**Files:**
- Create: `app/Http/Controllers/Ratings/RatingController.php` (`store`)
- Modify: `routes/api.php` (`POST /api/ratings`)
- Test: `tests/Feature/RatingsVoteTest.php`

**Interfaces:** Consumes `RatingInput`, `Signature`, `Limits` and `RatingsException`.

- [ ] **Step 1: Write the failing tests.** The vote for show `1` is signed over `lwtv-rating:v1:1:4:{now}`, and the show is created with `Show::create`, as `ShowsEndpointTest::show()` does.
  - `test_first_vote_is_saved`: 200 `{"saved":true}`, one row with `stars` 4 and `signed_at` set to now.
  - `test_newer_vote_replaces`: a vote at now+1 with 2 stars leaves one row, with 2 stars.
  - `test_exact_resend_is_duplicate`: 200 `{"saved":true,"duplicate":true}`.
  - `test_same_second_different_stars_is_stale` and `test_older_vote_is_stale`: 409 `stale_timestamp`, and the row is unchanged.
  - `test_clock_skew_both_ways`: now−601 and now+601 give 409 `clock_skew`. now±600 is accepted.
  - `test_unknown_key_is_401`, `test_bad_signature_is_401`, `test_unknown_show_is_422`, and `test_stars_out_of_range_is_invalid_request` (0, 6 and `"4"`).
  - `test_per_key_limit_counts_only_after_signature`: with `votes_per_key` set to 2, three bad-signature votes for key A, then two good ones, all succeed. The third good one is 429.
  - `test_response_has_date_header`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement it.** The order is: the per-IP limit, shape, the key is enrolled, signature, the per-key limit, the window, the show exists, then the compare and upsert in one `DB::transaction`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ratings): accept signed votes, one current vote per key and show`

### Task 8: The client module, without delete

**Files:**
- Create: `resources/js/store/ratings.ts`, `resources/js/store/pow.ts`, `resources/js/store/pow.worker.ts`, `resources/js/store/clock.ts`
- Modify: `resources/js/store/index.ts` (export `enroll`, `sendRating`, `RatingsApiError`)
- Test: `resources/js/store/ratings.test.ts`, `resources/js/store/pow.test.ts`, `resources/js/store/vectors.test.ts`

**Interfaces:**
- Consumes: `Identity` from `./identity` (`privateKey`, `publicKeyRaw`), and `toBase64Url` from `./base64url`.
- Produces:
  - `class RatingsApiError extends Error { readonly code: string | null; readonly status: number | null; readonly retryable: boolean }`, where `code` is null for network and timeout errors.
  - `enroll(identity: Identity): Promise<void>`
  - `sendRating(identity: Identity, showId: number, stars: 1|2|3|4|5): Promise<'saved'>`
  - `solve(token: string, publicKey: string, difficulty: number, signal?: AbortSignal): Promise<string>` in `pow.ts`. It uses the worker when `typeof Worker !== 'undefined'` and falls back to the main thread if the worker can't start.
  - `serverNow(): number` and `noteServerDate(res: Response): void` in `clock.ts`. The offset is kept in memory only.
  - `__resetRatingsForTests(): void`.

- [ ] **Step 1: Write the failing tests**
  - `vectors.test.ts`: every `valid` vector verifies with `crypto.subtle.verify('Ed25519', …)`, and every `invalid` one doesn't. Also: sign a fresh rating string with a freshly generated Web Crypto key and verify it. Never compare bytes.
  - `pow.test.ts`: `solve` on the fixture's `pow` returns the fixture's `solves` counter (the smallest one). `solves without a worker when Worker is undefined` (Review Focus 5). An aborted signal rejects.
  - `ratings.test.ts`, with `fetch` stubbed by `vi.stubGlobal`:
    - `sendRating` signs `lwtv-rating:v1:{id}:{stars}:{serverNow}`, and the body has exactly the five spec fields.
    - On 401 `unknown_key` it calls challenge, then enroll, then resends once, and returns `'saved'`.
    - On 409 `clock_skew` with a `Date` header 3600 s ahead, it re-signs once with the corrected time.
    - `clock offset ignores a missing Date header` (Review Focus 4).
    - Two `sendRating` calls for one show in the same second: the second waits for the next second (fake timers), and its timestamp is greater.
    - `retryable` is true for a network error, a timeout (10 s, fake timers), 429 and 503, and false for 422 and 401 `invalid_signature`.
    - A 200 with `duplicate` resolves `'saved'`. A 409 `stale_timestamp` rejects with a non-retryable error.
- [ ] **Step 2: Run them.** `npx vitest run resources/js/store`. Expected: FAIL.
- [ ] **Step 3: Implement the modules.** Load the worker with `new Worker(new URL('./pow.worker.ts', import.meta.url), { type: 'module' })` so Vite bundles it under `/build` (allowed by `worker-src 'self'`). Hash with `crypto.subtle.digest('SHA-256', …)`. Same-second serialization is a per-show promise chain plus the last timestamp sent for each show.
- [ ] **Step 4: Run them.** Expected: PASS. `npm run build:assets` lists a worker chunk.
- [ ] **Step 5: Measure solve time.** Add a throwaway page or a console snippet to the Browser pane at difficulty 18, and ask Mika for one iPhone run (Safari, via her local dev or a temporary staging build). Record the median of 5 runs per device in the API doc. If the iPhone median is over 5 s, propose a lower default to Mika rather than changing it yourself.
- [ ] **Step 6: Commit.** `feat(ratings): client enroll and signed votes, with the puzzle in a worker`

### Task 9: API doc

**Files:**
- Create: `docs/api/ratings-v1.md`

- [ ] **Step 1: Write it.** It covers the formats, the canonical strings, each endpoint with request and response examples (using the fixture's public test key, never a real one), the error table with what the client does for each, the clock-skew and same-second rules, the puzzle and the measured times, and the rate limits.
- [ ] **Step 2: Commit.** `docs(ratings): document the ratings API v1`

---

## PR 3: Delete, #19 (branch `claude/0-2-0-delete`)

### Task 10: The delete endpoint

**Files:**
- Modify: `app/Http/Controllers/Ratings/RatingController.php` (`destroy`), `routes/api.php` (`DELETE /api/ratings`)
- Test: `tests/Feature/RatingsDeleteTest.php`

- [ ] **Step 1: Write the failing tests**
  - `test_delete_removes_key_and_votes`: enroll, vote on two shows, then delete. The response is 200 `{"deleted":true}`, with 0 rows in both tables.
  - `test_delete_unknown_key_is_200`, and `test_delete_twice_is_200` (retry safety).
  - `test_delete_bad_signature_is_401_and_keeps_data`.
  - `test_delete_clock_skew_is_409`.
  - `test_delete_leaves_other_keys_alone`.
  - `test_delete_per_ip_limit`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement it.** Verify against the key in the request. Then, in a transaction, delete `rating_keys` where `public_key` matches; the cascade removes the votes.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ratings): signed delete of a key and all its votes`

### Task 11: The phone's delete and the dialog

**Files:**
- Modify: `resources/js/store/ratings.ts` (`deleteServerRatings`), `resources/js/store/index.ts`
- Modify: `resources/js/app/data.ts:43-48` (`deleteServerData`)
- Modify: `resources/js/app/settings/DeleteDialog.tsx`
- Test: `resources/js/store/ratings.test.ts`, `resources/js/app/settings/DeleteDialog.test.tsx`

**Interfaces:**
- Produces: `deleteServerRatings(identity: Identity): Promise<void>`. It has a 5 s timeout and handles `clock_skew` like a vote.
- `deleteServerData(): Promise<void>` resolves at once when `getIdentity()` is null, and otherwise rejects with `RatingsApiError`.

- [ ] **Step 1: Write the failing tests**
  - Store: `deleteServerRatings` signs `lwtv-delete:v1:{key}:{serverNow}`, sends `DELETE`, resolves on 200, and rejects as retryable after 5 s (fake timers).
  - Dialog:
    - The body text matches the approved copy exactly.
    - With no identity, confirming wipes, as today.
    - When the server delete rejects, the device is not wiped (`wipeEverything` not called), and "Try again" and "Delete from this phone only" both appear.
    - "Try again" calls the delete again and wipes on success.
    - "Delete from this phone only" wipes without calling the server.
    - Cancel stays available after a failure.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement it.** The failure message is shown in the existing `role="status"` region: "We couldn't reach our server, so nothing has been deleted yet." The `started` ref resets after a failure so the buttons work again. The two buttons replace "Delete everything" while in the failed state.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(settings): delete my data deletes server ratings first (#19)`

### Task 12: Ops docs and roadmap

**Files:**
- Modify: `docs/runbooks/deploy.md` (step 8: how to confirm the forwarding, from the host-nginx session's notes, and the app nginx's ratings paths not being logged)
- Modify: `docs/privacy/ratings.md` (logging section), `docs/api/ratings-v1.md` (the delete endpoint)
- Modify: `docs/plans/2026-11-25-app-roadmap.md` (0.2.0 detail; the CSP done)
- Modify: `CHANGELOG.md`

- [ ] **Step 1: Write the docs.** No tests.
- [ ] **Step 2: Run the full checks** from the Global Constraints. Expected: all green.
- [ ] **Step 3: Commit.** `docs(ratings): logging policy, the delete API and the roadmap`
- [ ] **Step 4: Close-out.** On GitHub, tick #12's last box and #15, #16 and #19's boxes in the PR bodies, with `Closes #15` and so on in the last PR that completes each.
