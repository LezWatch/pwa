# Catalogue v2 Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sync the PWA's catalogue from `lwtv/v2/app/catalogue` and `/availability`, store both as contract-checked snapshots with a wider `shows` table, and serve them at `/api/shows` and `/api/availability`.

**Architecture:** `LwtvAppSource` fetches and decodes the two routes. `CatalogueSync` checks each response with `App\Catalogue\AppCatalogueContract`, skips unchanged `data_version`s, guards against shrinkage, drops stray availability shows, and writes `shows` plus a `catalogue_snapshots` row per kind in transactions. `ShowController` and a new `AvailabilityController` serve the stored bodies with ETags.

**Tech Stack:** Laravel 13, PHP 8.4, SQLite, PHPUnit.

**Spec:** `docs/superpowers/specs/2026-12-01-catalogue-v2-sync-design.md`

## Global Constraints

- Work on `claude/catalogue-v2` branched from `production`; the PR targets a new `release/0.0.5` cut from `production`. No push or PR without Mika's go-ahead.
- Run tests on the host: `php artisan test`. Never inside the app container. Never `npm run build`.
- If admin tests fail unexpectedly, run `composer install` first (stale `vendor/` in worktrees).
- Routes requested: `{lwtv.api_url}/wp-json/lwtv/v2/app/catalogue?schema=1` and `.../availability?schema=1`.
- Retries: `lwtv.retry_delays`, only for `ConnectionException`, 5xx and 429 (same rule as v1).
- Shrink guard: `config('lwtv.max_shrink')` = `0.10`. Fail when incoming count is 0, or `incoming < existing * (1 - max_shrink)`; never when the `shows` table is empty.
- Shrink error copy: `catalogue has {N} shows, down from {M}; run lwtv:sync --force to accept it`
- Contract error copy: `{kind} failed the contract: ` + first 10 violations joined with `; ` + ` ({count} in all)`. Full list logged with `Log::error`.
- Serving: `ETag: "<version>"`, `Cache-Control: no-cache`, 304 on matching `If-None-Match`; 503 `{"error":"not_synced"}` with `Retry-After: 3600` before the first sync. `api` middleware group only (no cookies).
- JSON encoding for stored bodies: `JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR`.
- Commit messages: Conventional Commits, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Commit only when Mika says.

## Review Focus

1. **Empty dictionaries turn into `[]`.** `json_decode(..., true)` turns `{}` into `[]`, which re-encodes as a JSON array. `terms.stations: {}` or availability `shows: {}` must still be served as `{}`. Test in Task 3 (`SnapshotBody`).
2. **WordPress answers 200 with an HTML maintenance page or a JSON list.** Must be `CatalogueUnavailable`, not a contract failure with 1,000 violations. Test in Task 3.
3. **`If-None-Match` from a browser or proxy** may be weak (`W/"v1"`) or a list (`"a", "v1"`). Both must give 304. Test in Task 6.
4. **Non-ASCII titles** (emoji, `’`) must round-trip unescaped and pass the checker's text rule after serving. Test in Task 6.
5. **The first sync after the v1 deploy** has 2,296 v1 rows and no snapshot: it must write everything (not skip, not trip the guard unless it truly shrinks). Test in Task 5.

---

### Task 1: Move the contract checker into the app

**Files:**
- Move: `tests/Support/AppCatalogueContract.php` → `app/Catalogue/AppCatalogueContract.php` (`git mv`)
- Modify: `tests/Unit/AppCatalogueContractTest.php:8`

**Interfaces:**
- Produces: `App\Catalogue\AppCatalogueContract::catalogueViolations(array): list<string>`, `::availabilityViolations(array, ?array $catalogue = null): list<string>`, unchanged rules.

- [ ] **Step 1:** `git mv` the file, change its namespace to `App\Catalogue`, keep the docblock pointing at `docs/api/app-catalogue-v1.md`. Remove `tests/Support/` if empty.
- [ ] **Step 2:** In the test, `use App\Catalogue\AppCatalogueContract;`.
- [ ] **Step 3:** Run `php artisan test --filter=AppCatalogueContractTest`. Expected: PASS, same count as before.
- [ ] **Step 4:** Update the doc's **Samples** line in `docs/api/app-catalogue-v1.md` if it names the old path (it names the test only; leave it if so).
- [ ] **Step 5: Commit** `refactor: move the app catalogue contract checker into App\Catalogue`

### Task 2: Schema and models

**Files:**
- Create: `database/migrations/2026_12_01_000001_add_contract_fields_to_shows_table.php`
- Create: `database/migrations/2026_12_01_000002_create_catalogue_snapshots_table.php`
- Create: `database/migrations/2026_12_01_000003_add_versions_to_sync_runs_table.php`
- Create: `app/Models/CatalogueSnapshot.php`
- Modify: `app/Models/Show.php`, `app/Models/SyncRun.php`, `config/lwtv.php`
- Test: `tests/Feature/CatalogueSchemaTest.php`, `tests/Unit/LwtvConfigTest.php`

**Interfaces:**
- Produces:
  - `shows` columns added: `year_start` int null, `year_end` int null, `queer_death` bool default false, `trigger` string(8) null, `star` string(8) null, `lwtv_score` unsigned tinyint null, `viewer_score` float null, `viewer_votes` unsigned int null, `tmdb_id` unsigned int null, `formats`/`countries`/`stations`/`genres`/`tropes`/`similar` json null. `Show::$fillable` gets all; casts: the six json columns `array`, `queer_death` `boolean`, `viewer_score` `float`.
  - `catalogue_snapshots`: `kind` string(16) primary, `data_version` string, `generated_at` string, `body` longText, `catalogue_version` string null, `synced_at` timestamp, timestamps. `CatalogueSnapshot`: non-incrementing string key `kind`; constants `CATALOGUE = 'catalogue'`, `AVAILABILITY = 'availability'`; `public static function of(string $kind): ?self`.
  - `sync_runs` added: `catalogue_version` string null, `availability_version` string null, `catalogue_changed` bool null, `availability_changed` bool null, `availability_dropped` unsigned int null; fillable + casts (booleans, integer).
  - `config('lwtv.max_shrink')` → `0.10` (float, comment: largest fraction of shows one sync may remove without `--force`).

- [ ] **Step 1: Write failing tests.** `CatalogueSchemaTest::test_show_casts_term_lists_to_arrays` (create a `Show` with `tropes => [101, 102]`, `queer_death => true`, reload, assert `[101, 102]` and `true`); `test_snapshot_round_trips_by_kind` (create, `CatalogueSnapshot::of('catalogue')->data_version` equals; `of('availability')` is `null`). `LwtvConfigTest::test_max_shrink_defaults_to_ten_percent` asserts `0.10`.
- [ ] **Step 2:** Run `php artisan test --filter='CatalogueSchemaTest|LwtvConfigTest'`. Expected: FAIL (missing columns/class/key).
- [ ] **Step 3:** Write the three migrations (with `down()`), the model and config entry.
- [ ] **Step 4:** Run the same filter. Expected: PASS. Run the full suite: existing tests still PASS.
- [ ] **Step 5: Commit** `feat: widen shows and add catalogue snapshots for the v2 sync`

### Task 3: The v2 source and stored-body encoding

**Files:**
- Modify: `app/Catalogue/CatalogueSource.php`
- Create: `app/Catalogue/LwtvAppSource.php`, `app/Catalogue/SnapshotBody.php`
- Delete: `app/Catalogue/LwtvListShowsSource.php`, `app/Catalogue/ShowRecord.php`, `tests/Unit/LwtvListShowsSourceTest.php`, `tests/Fixtures/list-shows.json`
- Modify: `app/Providers/AppServiceProvider.php:18`, `tests/Concerns/FakesCatalogueSource.php`
- Test: `tests/Unit/LwtvAppSourceTest.php`, `tests/Unit/SnapshotBodyTest.php`

**Interfaces:**
- Produces:
  - `interface CatalogueSource { public function catalogue(): array; public function availability(): array; }`, both `@throws CatalogueUnavailable`. Update the interface docblock (no more "Today: list/shows").
  - `LwtvAppSource implements CatalogueSource`, constants `CATALOGUE_PATH = '/wp-json/lwtv/v2/app/catalogue'`, `AVAILABILITY_PATH = '/wp-json/lwtv/v2/app/availability'`; a private `fetch(string $path): array` with v1's HTTP options, `->get($url, ['schema' => 1])`.
  - `SnapshotBody::encode(string $kind, array $data): string`, re-objectifying empty dictionaries: for `catalogue`, each `terms.{TERM_FIELDS}`; for `availability`, `services`, `providers`, `regions`, `shows`. Uses the Global Constraints flags.
  - `FakesCatalogueSource::fakeSource(array|Throwable|null $catalogue = null, array|Throwable|null $availability = null)`: `null` means the fixture. Plus `catalogueFixture(): array` and `availabilityFixture(): array` reading `tests/Fixtures/app/*.json`. Remove `record()`.

- [ ] **Step 1: Write failing tests** in `LwtvAppSourceTest` with `Http::fake` and `Sleep::fake()`:
  - `test_fetches_catalogue_with_schema_pin`: fake `*/wp-json/lwtv/v2/app/catalogue?schema=1` with the fixture; assert returned `['data_version']` is `sample-catalogue-…` (whatever the fixture holds) and `Http::assertSent` URL contains `schema=1`.
  - `test_fetches_availability`: same for availability.
  - `test_html_page_is_unavailable`: 200 with `<html>…` body → `CatalogueUnavailable`.
  - `test_json_list_is_unavailable`: 200 with `[]` and with `[1,2]` → `CatalogueUnavailable`.
  - `test_404_is_not_retried`: one request sent, `CatalogueUnavailable` with "HTTP 404".
  - `test_500_is_retried_with_backoff`: `Sleep::assertSequence([Sleep::for(2000)->milliseconds(), Sleep::for(10000)->milliseconds()])`, then `CatalogueUnavailable`.
  - `test_connection_failure_is_unavailable`.
  In `SnapshotBodyTest`: `test_empty_term_dictionary_stays_an_object` (catalogue with `terms.stations = []` → encoded contains `"stations":{}`); `test_empty_availability_shows_stays_an_object`; `test_unicode_and_slashes_unescaped` (`"Mädchen’s 🌈"` and `https://x/y/` appear literally); `test_whole_float_keeps_its_fraction` (`viewer_score` `4.0` encodes as `4.0`).
- [ ] **Step 2:** Run `php artisan test --filter='LwtvAppSourceTest|SnapshotBodyTest'`. Expected: FAIL (classes missing).
- [ ] **Step 3:** Implement. A decoded value that isn't an array, or `array_is_list()` (including `[]`), is `CatalogueUnavailable("{$url} did not return a JSON object.")`.
- [ ] **Step 4:** Swap the binding, delete the v1 files, rewrite `FakesCatalogueSource`. Run the two test classes: PASS. (`CatalogueSync` and its tests are red until Task 4; don't commit yet.)

### Task 4: Sync the catalogue and availability

**Files:**
- Modify: `app/Catalogue/CatalogueSync.php`
- Create: `app/Catalogue/ShowRows.php`
- Modify tests: `tests/Feature/CatalogueSyncTest.php`, `tests/Feature/SyncCatalogueTest.php`, `tests/Feature/AdminSyncTest.php` (replace `record()` lists with fixture or edited fixture)
- Test: `tests/Feature/CatalogueV2SyncTest.php`

**Interfaces:**
- Consumes: Task 1 checker, Task 2 models, Task 3 `CatalogueSource`, `SnapshotBody`, `FakesCatalogueSource`.
- Produces:
  - `ShowRows::fromContract(array $show, Carbon $now): array`: one upsert row. JSON columns are `json_encode`d here, because `upsert` skips casts.
  - `CatalogueSync::run(string $trigger, bool $force = false): SyncRun`. Lock and failure handling unchanged.
  - A contract or shrink failure is recorded as `STATUS_FAILED` with the Global Constraints copy and returned, not thrown (same as `CatalogueUnavailable` today).

Algorithm (spec "Sync" section). Write it this way:

```
catalogue = source->catalogue()
stored = CatalogueSnapshot::of(CATALOGUE)
if stored && stored.data_version === catalogue.data_version: catalogueChanged = false
else:
  violations → fail("catalogue")
  shrink guard (Task 5) → fail
  transaction { upsert shows (chunks of 500), delete missing, upsert snapshot (SnapshotBody::encode, synced_at=now) }
  catalogueChanged = true
storedCatalogue = decode(CatalogueSnapshot::of(CATALOGUE).body)
availability = source->availability()
prev = CatalogueSnapshot::of(AVAILABILITY)
if prev && prev.data_version === availability.data_version && prev.catalogue_version === storedCatalogue.data_version:
  availabilityChanged = false
else:
  ids = set of storedCatalogue.shows[].id as strings
  dropped = count of availability.shows keys not in ids; remove them
  violations(availability, storedCatalogue) → fail("availability")   // catalogue already written stays
  upsert AVAILABILITY snapshot with catalogue_version = storedCatalogue.data_version
  availabilityChanged = true; log info when dropped > 0
record versions, changed flags, dropped, counts (unchanged catalogue: total = Show::count(), added/updated/removed = 0)
```

An availability fetch error after a written catalogue also fails the run and keeps the catalogue.

- [ ] **Step 1: Write failing tests** in `CatalogueV2SyncTest` (all through `app(CatalogueSync::class)->run('cli')`):
  - `test_first_sync_stores_shows_and_both_snapshots`: 9 shows; `Show::find(90001)` has `year_start 2019`, `star 'gold'`, `tropes [102]`, `similar [90002]`; both snapshots exist; stored bodies decode and pass the checker with zero violations; run has both versions and `catalogue_changed`/`availability_changed` true.
  - `test_same_versions_skip_both`: sync twice; second run `catalogue_changed false`, `availability_changed false`, `total 9`, `added 0`; snapshot `synced_at` unchanged (use `travel`).
  - `test_catalogue_violation_keeps_everything`: first sync good; then a catalogue with a new `data_version` and `shows[0].trigger = 'medium'`; run failed, error starts `catalogue failed the contract: shows[0].trigger`, ends `(1 in all)`; shows and both snapshots unchanged; availability never requested (fake source counts calls).
  - `test_availability_violation_keeps_new_catalogue_and_old_availability`.
  - `test_stray_availability_shows_are_dropped`: availability adds `"99999": {"US": {"flatrate": [8]}}`; run succeeded, `availability_dropped 1`, stored body has no `99999`.
  - `test_new_catalogue_recleans_unchanged_availability`: second catalogue drops show 90009 (with 10 rows seeded first so the guard passes, or `force`), same availability version; stored availability no longer has `90009`, `catalogue_version` updated.
  - `test_failed_availability_fetch_is_recleaned_next_run`: run 1 good; run 2 new catalogue without 90009 and availability throws `CatalogueUnavailable`; run 3 same catalogue, availability back with its old version; stored availability lacks `90009`.
  - `test_shows_removed_upstream_are_deleted` and `test_fetch_error_keeps_everything`.
- [ ] **Step 2:** Run `php artisan test --filter=CatalogueV2SyncTest`. Expected: FAIL.
- [ ] **Step 3:** Implement `ShowRows` and the new `CatalogueSync::sync`.
- [ ] **Step 4:** Update the three existing test classes to the fixture-based source. Their count assertions become fixture-based (for example `Synced 9 shows (9 added, 0 updated, 0 removed).`). Keep every lock/busy/stalled test.
- [ ] **Step 5:** Run `php artisan test`. Expected: all PASS except `ShowsEndpointTest` API tests (fixed in Task 6). Note which fail.
- [ ] **Step 6: Commit** (Tasks 3 and 4 together) `feat: sync the v2 app catalogue and availability routes`

### Task 5: Shrink guard and `--force`

**Files:**
- Modify: `app/Catalogue/CatalogueSync.php`, `app/Console/Commands/SyncCatalogue.php`
- Test: `tests/Feature/CatalogueV2SyncTest.php`, `tests/Feature/SyncCatalogueTest.php`

**Interfaces:**
- Consumes: `CatalogueSync::run(string $trigger, bool $force = false)` from Task 4.
- Produces: `lwtv:sync {--trigger=cli} {--force : Accept a catalogue that shrank by more than lwtv.max_shrink}`.

- [ ] **Step 1: Write failing tests:**
  - `test_empty_catalogue_fails_and_keeps_everything` (fixture with `shows: []`, all terms `{}`: passes the checker; run fails with `catalogue has 0 shows, down from 9; run lwtv:sync --force to accept it`).
  - `test_drop_over_ten_percent_fails`: first sync 9; then 8 shows (11%) → failed, 9 rows remain.
  - `test_drop_of_exactly_ten_percent_passes`: seed 10 `Show` rows, sync fixture of 9 → succeeded.
  - `test_force_accepts_a_big_drop`: `run('cli', force: true)` with 8 → succeeded, 8 rows.
  - `test_first_sync_over_v1_rows_writes_everything`: seed 9 v1-style rows (ids 90001-90009, only title/slug/url/on_air), no snapshot → succeeded, `catalogue_changed true`, row 90001 now has `star 'gold'`.
  - `test_empty_table_is_never_blocked`.
  - In `SyncCatalogueTest`: `test_force_option_is_passed` (`artisan('lwtv:sync --force')` after a big drop exits 0).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the guard before the transaction, comparing against `Show::count()`. Wire `--force`.
- [ ] **Step 4:** Run `php artisan test --filter='CatalogueV2SyncTest|SyncCatalogueTest'`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: refuse a catalogue that shrinks by more than 10% unless forced`

### Task 6: Serve `/api/shows` and `/api/availability`

**Files:**
- Modify: `app/Http/Controllers/ShowController.php`, `routes/api.php`
- Create: `app/Http/Controllers/AvailabilityController.php`, `app/Http/Controllers/Concerns/ServesSnapshots.php` (trait)
- Test: `tests/Feature/ShowsEndpointTest.php`, `tests/Feature/AvailabilityEndpointTest.php`

**Interfaces:**
- Consumes: `CatalogueSnapshot::of()`.
- Produces: trait method `protected function snapshotResponse(Request $request, string $kind, callable $etag): Response`. ETag for catalogue: `data_version`; for availability: `"{data_version}.{catalogue_version}"`. Remove `ShowController::SCHEMA_VERSION` and the old `index()` mapping. `page()` is unchanged.

- [ ] **Step 1: Write failing tests** (both classes, via `seedSnapshots()` that runs a real sync with the fake source):
  - `test_api_serves_the_stored_catalogue`: `getJson('/api/shows')` OK, `Content-Type` json, decoded body has zero `catalogueViolations`, `data_version` equals the fixture's.
  - `test_api_sends_etag_and_no_cache`: `ETag` `"<version>"`, `Cache-Control` contains `no-cache`.
  - `test_matching_if_none_match_gives_304`, plus weak `W/"<v>"` and list `"x", "<v>"` forms; empty body.
  - `test_stale_if_none_match_gives_200`.
  - `test_not_synced_gives_503`: `{"error":"not_synced"}`, `Retry-After: 3600`.
  - `test_unicode_title_round_trips`: catalogue fixture with `shows[0].title = 'Mädchen’s 🌈'`; raw response content contains it literally; checker passes.
  - `test_api_sets_no_cookies` (keep).
  - Availability: the same set, plus `test_etag_changes_when_catalogue_recleans`.
  - Keep `test_home_lists_show_titles` and `test_home_explains_when_empty`.
- [ ] **Step 2:** Run `php artisan test --filter='ShowsEndpointTest|AvailabilityEndpointTest'`. Expected: FAIL.
- [ ] **Step 3:** Implement. Return `response($body, 200, ['Content-Type' => 'application/json'])`. Laravel's `Response::setEtag()` plus `isNotModified($request)` handles weak and list forms.
- [ ] **Step 4:** Run the full suite. Expected: all PASS.
- [ ] **Step 5: Commit** `feat: serve the synced catalogue and availability with ETags`

### Task 7: Run messages, admin time limit, and docs

**Files:**
- Modify: `app/Console/Commands/SyncCatalogue.php`, `app/Http/Controllers/Admin/SyncController.php`, `resources/views/admin/dashboard.blade.php`, `README.md` (API section, if it documents `/api/shows`), `docs/api/app-catalogue-v1.md` (one line: the PWA serves these at `/api/shows` and `/api/availability`)
- Create: `app/Catalogue/RunSummary.php`
- Test: `tests/Feature/SyncCatalogueTest.php`, `tests/Feature/AdminSyncTest.php`

**Interfaces:**
- Produces: `RunSummary::for(SyncRun $run): string`, used by both the command and admin flash. Text: `Synced {total} shows ({added} added, {updated} updated, {removed} removed)` + `; catalogue unchanged` when `catalogue_changed === false` + `; availability unchanged` when `availability_changed === false` + `; {n} availability shows dropped` when `n > 0` + `.`

- [ ] **Step 1: Write failing tests:** command output after a second identical sync is `Synced 9 shows (0 added, 0 updated, 0 removed); catalogue unchanged; availability unchanged.`; with one stray, `Synced 9 shows (9 added, 0 updated, 0 removed); 1 availability shows dropped.`; admin flash matches the same text; dashboard status cell has `title="catalogue <v> · availability <v>"`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Change `set_time_limit(120)` to `set_time_limit(300)` and update its comment (two routes, retries, ~200 s worst case). Update the command's `$description` to "Fetch the LezWatch.TV app catalogue and availability and update the local copy".
- [ ] **Step 4:** Run `php artisan test` and `vendor/bin/pint --test`. Expected: PASS, no style issues (run `vendor/bin/pint` on changed files if needed).
- [ ] **Step 5: Commit** `feat: report unchanged routes and dropped shows after a sync`

### Task 8: Live smoke check (no writes to production data)

- [ ] **Step 1:** In a temp SQLite DB on the host: `DB_DATABASE=<scratchpad>/smoke.sqlite php artisan migrate --force && DB_DATABASE=… php artisan lwtv:sync`. Expected: `Synced 2296 shows (2296 added, …)` (count may differ slightly), exit 0.
- [ ] **Step 2:** Run again. Expected: `…; catalogue unchanged; availability unchanged.`
- [ ] **Step 3:** Report the numbers and timing to Mika. Nothing to commit.
