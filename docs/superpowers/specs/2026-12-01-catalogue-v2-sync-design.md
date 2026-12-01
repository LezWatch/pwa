# Catalogue v2 sync design

**Date:** 2026-12-01
**Release:** 0.0.5, on a new `release/0.0.5` cut from `production` (Mika's pick). It doesn't
depend on 0.0.4 (#43); whichever release merges second takes the other's version bump in its
merge.
**Contract:** `docs/api/app-catalogue-v1.md` (schema version 1)
**Roadmap item:** "A v2 `CatalogueSource` for those routes, with a wider `shows` table and `/api/shows`"

## Why

The phone filters the catalogue itself, so the server must never learn a user's filters, watched
list or ratings. It can only do that if it hands every phone the whole public catalogue and lets the
phone do the work. WordPress now serves that catalogue in the agreed shape (lwtv-underscores 8.1.0
and 8.1.1). On 2026-12-01 both production routes passed the contract checker: 2,296 shows, with
the catalogue at about 0.9 MB and availability at about 2.4 MB. This work makes the PWA server
sync those two routes and serve them to phones, which are already built against
`tests/Fixtures/app/*.json`.

## Goals

- `lwtv:sync` reads `GET {lwtv.api_url}/wp-json/lwtv/v2/app/catalogue` and `/availability`.
- Every response is checked against the contract before anything is written. A response that fails
  the check leaves the last good data exactly as it was.
- A route whose `data_version` matches the stored one is not checked or written again.
- `GET /api/shows` serves the stored catalogue in the contract's shape. `GET /api/availability`
  serves the stored availability file.
- The `shows` table holds every contract field, so the server can query shows (the home page today;
  ratings and search later).
- PHPUnit on the host covers all of the above.

## Non-goals

- No per-region availability files. The contract keeps that as a fallback only.
- No title search (Meilisearch comes later).
- No phone-side changes. The setup screens and the store (#43) read these endpoints later.
- No changes on the WordPress side.

## Anti-goals

- A bad or partial WordPress response that empties or corrupts what phones get.
- Any phone request that reaches WordPress, or a phone request that carries user choices.
- Phones downloading 2.4 MB again when nothing has changed.

## Constraints

- The app and scheduler containers share only the SQLite volume. Anything the sync stores must go
  in the database, not on disk.
- Laravel 13 and SQLite, following the existing `App\Catalogue` patterns: the sync lock in
  `CatalogueSync`, `SyncRun` records, and `lwtv.retry_delays` retries for connection failures,
  5xx and 429 only.
- The live routes send `Cache-Control: max-age=0` and no `ETag` or `Last-Modified`, so the sync
  can't ask whether a route has changed. It downloads the route and compares `data_version`.
- Tests run on the host only. Never run `npm run build`.

## Approaches considered

**What `/api/shows` serves:**
- **The contract's shape (picked by Mika):** the envelope, `terms` and `shows[]`, the same as
  `tests/Fixtures/app/catalogue.json`. The phone parses fixture data and live data with the same
  code.
- A flat list with more columns: a smaller change, but the phone would get no term dictionaries
  without a second endpoint.

**How availability is held:**
- **A snapshot row (picked by Mika):** the checked JSON body, stored in one row with its
  `data_version` and served exactly as stored.
- Normalised provider, service, region and offer tables: a lot of schema for data the server never
  queries, and the JSON has to be rebuilt on every request.
- Proxying to WordPress on each phone request: ruled out. It makes the PWA depend on WordPress being
  up, and the server would make a request to WordPress for every phone that asks.

**When availability lists shows the catalogue doesn't have** (the two routes refresh on
different schedules):
- **Store the file and drop those shows (picked by Mika).** The number dropped is logged and
  recorded on the run.
- Reject the file: stricter, but one unpublished show would hold back every streaming update
  until the next availability refresh.

## The design

### Storage

- **New table `catalogue_snapshots`**, one row per kind (`catalogue`, `availability`): `kind`
  (primary key), `data_version`, `generated_at`, `body` (long text, the JSON the server serves),
  `synced_at`, timestamps, and `catalogue_version` (nullable; set on the `availability` row only:
  the catalogue `data_version` its strays were removed against). The `body` is re-encoded with `JSON_UNESCAPED_SLASHES |
  JSON_UNESCAPED_UNICODE` after availability strays are removed, so it isn't byte-identical to
  what WordPress sent.
- **Wider `shows` table** (a new migration that adds columns): `year_start`, `year_end`,
  `queer_death`, `trigger`, `star`, `lwtv_score`, `viewer_score` (float), `viewer_votes` and
  `tmdb_id`, all nullable except `queer_death`, which defaults to false. Plus JSON columns
  `formats`, `countries`, `stations`, `genres`, `tropes` and `similar` (lists of ids), cast to
  arrays on the model. Rows from the v1 sync keep their ids and get the new fields on the first
  v2 sync.
- **`sync_runs` gets** `catalogue_version` and `availability_version` (nullable strings: the
  `data_version` each route had on that run), `catalogue_changed` and `availability_changed`
  (nullable booleans), and `availability_dropped` (nullable integer).

### The contract checker moves into the app

`tests/Support/AppCatalogueContract.php` becomes `app/Catalogue/AppCatalogueContract.php`
(namespace `App\Catalogue`) with no change to its rules. The sync needs it at runtime. The
existing `tests/Unit/AppCatalogueContractTest.php` and its fixtures keep testing it there. The
doc's rule still holds: when the doc and the class disagree, the doc wins.

### Source

`CatalogueSource` changes to return the two decoded responses, not show records:

```php
interface CatalogueSource
{
    /** @return array<string, mixed> the decoded catalogue response */
    public function catalogue(): array;

    /** @return array<string, mixed> the decoded availability response */
    public function availability(): array;
}
```

Both request their route with `?schema=1`, which the live routes already accept (200 on
2026-12-01). Pinning it means a future schema bump on WordPress keeps serving this build
instead of failing every sync until the PWA ships an update. *(Builder's call, after the review.)*

Both throw `CatalogueUnavailable` when the route can't be reached, returns a non-2xx status,
or isn't a JSON object. The implementation, `LwtvAppSource`, reuses the v1 source's HTTP setup:
`verify_tls`, `timeout`, and `retry_delays` with the same rules for what's worth retrying.

The source fetches and decodes. Checking the contract is the sync's job, so the fake source in
the tests can hand the sync bad data directly.

**v1 is retired.** `LwtvListShowsSource`, `ShowRecord`, `tests/Fixtures/list-shows.json`
and `LwtvListShowsSourceTest` are removed, and the container binds `CatalogueSource` to
`LwtvAppSource`. The v1 route can't supply terms, a `data_version` or availability, so keeping
it behind a switch would leave a second code path nobody runs.

### Sync (`CatalogueSync::sync`)

The lock and `SyncRun` handling stay as they are. Inside a run:

1. **Catalogue.** Fetch it.
   - If its `data_version` equals the stored snapshot's, mark it unchanged. Nothing is checked or
     written.
   - Otherwise run `catalogueViolations()`. If there are violations, the run fails, with the error
     "catalogue failed the contract: " plus the first 10 violations and the total count. The full
     list goes to the log. Nothing is written, and availability isn't fetched.
   - **Shrink guard (Mika's pick).** If it passes the check but has no shows, or more than 10%
     fewer shows than the `shows` table holds now, the run fails with "catalogue has N shows,
     down from M; run lwtv:sync --force to accept it". Nothing is written, and availability isn't
     fetched. `lwtv:sync --force` skips this guard for one run. The admin button never forces.
     The threshold lives in `config/lwtv.php` as `max_shrink` (0.10).
   - If it passes, in one transaction: upsert every show with all contract fields, delete the
     shows that aren't in the response, and replace the `catalogue` snapshot. `added`, `updated`,
     `removed` and `total` are counted as in v1.
2. **Availability.** Fetch it.
   - If its `data_version` equals the stored snapshot's *and* the snapshot's `catalogue_version`
     equals the stored catalogue's `data_version`, mark it unchanged and stop. Comparing against
     the stored snapshot, not "did the catalogue change this run", covers a run that stored a new
     catalogue and then failed to fetch availability: the next run still re-cleans it.
     *(Builder's call, after the review.)*
   - *(Added after the final review.)* First check the file's shape on its own, so a mangled file
     can't be cleaned into a valid one. Then, unless `--force`: refuse ("availability lists N
     shows the catalogue lacks, of M; run lwtv:sync --force to accept it") when more than
     `max_shrink` of its shows are strays, and refuse ("availability has no shows; …") when none
     are left. A re-keyed or empty file would otherwise wipe every phone's streaming data.
   - Otherwise remove from `shows` every id that isn't in the catalogue now stored, then run
     `availabilityViolations($availability, $storedCatalogue)`. If there are violations, the run
     fails, with the same error format but labelled "availability". The catalogue written in step 1
     stays, because it passed its own check. Otherwise replace the `availability` snapshot and
     record how many shows were dropped.
   - The `data_version` stored is the one WordPress sent, even after strays are dropped. So when
     the catalogue changes, an unchanged availability file is downloaded, cleaned and stored again.
     That keeps it consistent with the new catalogue.
3. **The run record** gets the two versions, the two changed flags and the dropped count. A run
   where both routes are unchanged still counts as `succeeded`, with `total` set to the current
   show count and `added`, `updated` and `removed` set to 0.

A fetch error (`CatalogueUnavailable`) fails the run the same way v1 does, logged and recorded.

### Serving

- **`GET /api/shows`** returns the `catalogue` snapshot's `body` as `application/json`, unchanged.
  `schema_version` in that response is the contract's 1. The old flat `/api/shows` shape also said
  1, but nothing consumes it yet: the setup screens aren't built.
- **`GET /api/availability`** does the same with the `availability` snapshot.
- Both send `ETag: "<data_version>"` and `Cache-Control: no-cache`, and return `304` with no
  body when `If-None-Match` matches. For availability, the ETag is built from both the
  availability snapshot's own two versions (`"<data_version>.<catalogue_version>"`), so it
  changes exactly when the stored body does.
- **Before the first v2 sync,** both return `503` with `{"error": "not_synced"}` and
  `Retry-After: 3600`, so a phone keeps the copy it has instead of storing an empty catalogue.
- Both stay in the `api` middleware group: no sessions, no cookies.
- The home page (`/`) keeps reading the `shows` table, sorted by title, unchanged.

### Commands and admin

- The `lwtv:sync` output and the admin flash message stay "Synced N shows (…)", with
  "; catalogue unchanged" and "; availability unchanged" added when that's the case, plus "; N
  availability shows dropped" when N > 0.
- The admin sync's `set_time_limit` goes from 120 to 300. Two routes, each with a 30-second
  timeout tried up to three times, can take about 200 seconds in the worst case.
- The admin run table shows the two versions in a hover title on the status cell. Nothing else
  changes in the admin UI.

## Tests (PHPUnit, host)

- **Source:** `Http::fake` for both routes. It decodes JSON objects; throws on non-JSON, on
  arrays, on 404 (no retry) and on 500 (retried, with `Sleep::fake()` and `Sleep::assertSequence`).
- **Sync, with a fake source and the fixtures:**
  - The first sync stores both snapshots and all the show fields.
  - The same `data_version`s again: both routes are unchanged and the snapshots aren't touched.
  - A catalogue with a violation: the run fails, and the shows and both snapshots keep their old
    values.
  - Availability with a violation: the run fails, the new catalogue stays, and the old availability
    stays.
  - Availability listing an unknown show: the show is dropped, the file is stored, and the dropped
    count is recorded.
  - A new catalogue with unchanged availability: availability is cleaned and stored again.
  - Shows removed upstream are deleted.
  - An empty catalogue, or one more than 10% smaller, fails the run and keeps everything; a drop
    of exactly 10% passes; `--force` accepts a bigger drop; an empty `shows` table (first sync)
    is never blocked.
  - A fetch error keeps everything as it was.
- **Endpoints:** `/api/shows` and `/api/availability` return the stored bodies and pass the
  contract checker; 304 when `If-None-Match` matches; 503 before the first sync; no cookies.
- **Existing tests** (`CatalogueSyncTest`, `SyncCatalogueTest`, `AdminSyncTest`,
  `ShowsEndpointTest`) are updated to the new source and shapes.

## Left to the builder

- Class and method names inside `App\Catalogue`, beyond those named here.
- How show rows are mapped from the contract (a small mapper class or a method on the sync).
- The migrations' file names and their order.
- Changes to the `FakesCatalogueSource` helper, as long as tests can feed raw arrays.
