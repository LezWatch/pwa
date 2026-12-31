# LWTV app catalogue API, schema version 1

**Status:** agreed (see [LezWatch/pwa#35](https://github.com/LezWatch/pwa/issues/35))
**Date:** 2026-11-23, agreed 2026-11-24
**Implements:** [LezWatch/lwtv-underscores#755](https://github.com/LezWatch/lwtv-underscores/issues/755) (server) for the screens in `docs/design/screens/`
**Samples:** `tests/Fixtures/app/catalogue.json`, `tests/Fixtures/app/availability.json`, checked against this doc by `tests/Unit/AppCatalogueContractTest.php`

This is the contract between LezWatch.TV (WordPress) and the PWA's Laravel server. WordPress
builds it; the Laravel sync (`lwtv:sync`) reads it; the Laravel server then serves its own
copy to devices. Both sides build and test against the sample files until the real routes exist.

## Who calls what

```
lezwatchtv.com  --(lwtv:sync, every 6h)-->  PWA server  --(GET /api/...)-->  phones
```

The PWA server serves its copies at `/api/shows` and `/api/availability` (see the README).

Devices never call WordPress. So a request WordPress sees comes from one server, never
carries a user's choices, and needs no query parameters. Filtering happens on the phone.

## Routes

Both are public `GET` routes with no parameters, cached on the WordPress side with the
data-version pattern `Export_JSON::export_list()` already uses.

| Route | Holds |
|-------|-------|
| `/wp-json/lwtv/v2/app/catalogue` | One record per show, plus the term dictionaries |
| `/wp-json/lwtv/v2/app/availability` | Where each show can be watched, per region |

They are separate because they change at different speeds: availability is refreshed from
TMDB on its own schedule, and it's the bigger file.

## Rules for both

- **Envelope:** every response is an object with `schema_version` (integer), `generated_at`
  (ISO 8601, UTC) and `data_version` (an opaque string that changes whenever the data does).
  The sync can skip work when `data_version` hasn't changed.
- **Versioning:** adding a field is not a breaking change, and the client ignores fields it
  doesn't know. Removing, renaming or changing the meaning of a field bumps `schema_version`,
  and the old version keeps being served at the same route with `?schema=1` until the PWA
  has moved. (That one parameter is about the client build, not the user.)
- **Ids:** WordPress post and term ids, as integers. Object keys are those ids as strings,
  because JSON keys always are.
- **Missing values** are `null`, never `""`, `0` or `false`. A field is always present.
- **Text** is plain UTF-8 with entities already decoded (`’` not `&#8217;`), and no HTML.
- **Order:** `shows` is sorted by `id`. The client sorts for display.

## Catalogue

```json
{
  "schema_version": 1,
  "generated_at": "2026-11-23T18:00:00Z",
  "data_version": "c0ffee12",
  "terms": {
    "tropes":    { "101": { "slug": "law-enforcement", "name": "Law enforcement", "category": "na" } },
    "genres":    { "301": { "slug": "drama", "name": "Drama" } },
    "formats":   { "401": { "slug": "tv-show", "name": "Series" } },
    "countries": { "501": { "slug": "usa", "name": "USA" } },
    "stations":  { "601": { "slug": "max", "name": "Max" } }
  },
  "shows": [
    {
      "id": 90001,
      "slug": "the-lantern-years",
      "title": "The Lantern Years",
      "url": "https://lezwatchtv.com/show/the-lantern-years/",
      "added": "2019-04-02T17:20:00Z",
      "year_start": 2019,
      "year_end": 2023,
      "seasons": 3,
      "on_air": false,
      "formats": [401],
      "countries": [501],
      "stations": [601],
      "genres": [301],
      "tropes": [102],
      "queer_death": false,
      "trigger": "low",
      "star": "gold",
      "we_love": true,
      "lwtv_score": 84,
      "viewer_score": null,
      "viewer_votes": null,
      "tmdb_id": 210001,
      "similar": [90002]
    }
  ],
  "airing": [
    {
      "show_id": 90001,
      "airs_at": "2026-11-24T02:00:00Z",
      "air_date": "2026-11-23",
      "season": 4,
      "episode": 7,
      "episode_title": "Low Tide",
      "all_day": false,
      "all_day_reason": null
    }
  ]
}
```

### Show fields

| Field | Type | Source in WordPress | Notes |
|-------|------|---------------------|-------|
| `id` | int | post ID | Same id `list/shows` uses today, so existing rows carry over. |
| `slug`, `title`, `url` | string | post | `url` is the show's page on lezwatchtv.com. |
| `added` | string (ISO 8601 UTC, e.g. `"2024-03-18T14:02:11Z"`) or null | the post's `post_date_gmt`, or a stamped-once meta (lwtv-underscores#828) | When the show reached LezWatch.TV, in the same format as `generated_at`. `null` when unknown. Drives the "Recently added" list order. |
| `year_start` | int or null | `Airdates` start | Card meta line ("2019 · Series · Max"). |
| `year_end` | int or null | `Airdates` finish | `null` while on air or unknown. |
| `seasons` | positive int or null | `lezshows_seasons` | `null` when unknown, never `0`. Card meta line ("2019 · 3 seasons · Series"). |
| `on_air` | bool | `lezshows_on_air` | |
| `formats`, `countries`, `stations`, `genres`, `tropes` | int[] | `lez_formats`, `lez_country`, `lez_stations`, `lez_genres`, `lez_tropes` | Term ids into `terms`. Empty array when none. |
| `queer_death` | bool | `dead-queers` trope | Drives "Hide shows where a queer character dies". |
| `trigger` | `"low"`, `"med"`, `"high"` or null | `lez_triggers` slug, else `lezshows_triggerwarning` meta, run through `Trigger_Warning::normalize()` | The same lookup the show page uses (`Content_Warning`), so legacy `on` and `medium` arrive as `high` and `med`. normalize()'s `"none"` is sent as `null`. `null` means **no warning listed**, which is not the same as "safe". The trigger filter never hides a `null` show. |
| `star` | `"gold"`, `"silver"`, `"bronze"`, `"anti"` or null | `lez_stars` slug | `anti` is the app's Black star: hidden unless the user turns it on. |
| `we_love` | bool | `lezshows_worthit_show_we_love` | `true` when the show is a Show We Love. A heart beside the title. |
| `lwtv_score` | int 0–100 or null | `lezshows_the_score`, rounded | `null` shows as "N/A". |
| `viewer_score` | number 1–5 or null | viewer score meta (lwtv-underscores#757) | `null` until that exists, and below the minimum vote count. |
| `viewer_votes` | int or null | same | |
| `tmdb_id` | int or null | `lezshows_tmdb_id` | Links availability to TMDB's watch pages. |
| `similar` | int[] | `lezshows_similar_shows` | Curated similar shows, by show id. Ids not in this catalogue are dropped. |

Fields are listed in the order WordPress builds them.

`seasons` and `we_love` were added in PWA 0.4.1 ([LezWatch/pwa#150](https://github.com/LezWatch/pwa/issues/150),
WordPress side [LezWatch/lwtv-underscores#792](https://github.com/LezWatch/lwtv-underscores/issues/792)).
Adding them is not a breaking change, so this stays schema 1. WordPress sends both on every show
([LezWatch/lwtv-underscores#797](https://github.com/LezWatch/lwtv-underscores/pull/797)), and since
PWA 0.4.2 they are required like any other field: the sync rejects a catalogue with a show that
lacks either one ([LezWatch/pwa#155](https://github.com/LezWatch/pwa/issues/155)). Phones can still
hold a catalogue cached before 0.4.1, so the app alone reads a missing `we_love` as `false` and a
missing `seasons` as `null`.

`added` was added in PWA 0.6.0 ([LezWatch/pwa#160](https://github.com/LezWatch/pwa/issues/160),
WordPress side [LezWatch/lwtv-underscores#828](https://github.com/LezWatch/lwtv-underscores/issues/828)),
the same way: it stays schema 1. WordPress sends it on every show, as `null` when the post has no
date (LezWatch.TV 8.1.6), and since PWA 0.6.0 it is required like any other field: the sync rejects a
catalogue with a show that lacks it. Phones can still hold a catalogue cached before 0.6.0, so the
app alone reads a missing or unreadable `added` as `null`, and the "Recently added" list order is
offered only once at least one show has a date.

The `dead-queers` trope also appears in `tropes`, so the trope list stays honest; `queer_death`
is a shortcut, so the client doesn't need to know that slug.

### Term dictionaries

Each holds every term used by at least one show in the response, and no others, as `{ "slug", "name" }`.
Tropes also carry `category`, after `name`: how LezWatch.TV's show score counts the trope, one of
`"good"`, `"maybe"`, `"bad"`, `"ploy"` or `"na"` (neither way). It is never `null`; a trope with no
category set is `"na"`. Editors set it on the trope (ACF), and changing it rescores the shows that use
it. `maybe` tropes are good only when the show doesn't also have Queer-for-Ratings; that rule lives in
the score, not in this field. The death trope (`dead-queers`) has a category like any other, and
`queer_death` stays the shortcut for the filter.
The phone's trope list (A2, B2) is built from `terms.tropes`, sorted by `name`. Stars and
trigger levels are fixed lists in the app, not dictionaries, because the screens hard-code
their order and wording.

### Airing

`airing` lists the episodes of catalogue shows airing today through the next 7 days, in
LezWatch.TV's site time. WordPress matches TVmaze's episodes (the data behind the site's calendar)
to shows by `lezshows_tvmaze_id`, and leaves out any it can't match. It is always present, as `[]`
when nothing airs, and it is sorted by `airs_at`, then `show_id`. The window moves each time the
catalogue is rebuilt; the catalogue cache ends at site midnight at the latest.

| Field | Type | Notes |
|-------|------|-------|
| `show_id` | int | A show in this catalogue's `shows`. |
| `airs_at` | string (ISO 8601 UTC) | When it airs. The phone shows it in the device's own time. For an all-day entry, 00:00 on `air_date` in the show's timezone. |
| `air_date` | string (`YYYY-MM-DD`) | The day TVmaze gives. All-day entries are placed by this, not by `airs_at`. |
| `season`, `episode` | whole number or null | `null` when TVmaze has none (specials). |
| `episode_title` | string or null | Plain text. |
| `all_day` | bool | `true` when TVmaze has no time, or the show is a streaming (web channel) release, whose TVmaze times aren't real. |
| `all_day_reason` | `"streaming"`, `"no_time"` or null | Why an entry is all-day. `"streaming"` when the show is a TVmaze web channel release, even one TVmaze gives no time; `"no_time"` when a broadcast episode has no time; `null` when `all_day` is `false`. The station doesn't decide it: a show can have a broadcast LWTV station (Yellowjackets, Showtime) and still be a Paramount+ web channel drop on TVmaze. |

Every episode airing is listed, whatever station or country: the phone adds "Also on [service]" from
availability.

`airing` and trope `category` were added in PWA 1.2.0, WordPress side in LezWatch.TV 8.3.0
([LezWatch/lwtv-underscores#925](https://github.com/LezWatch/lwtv-underscores/pull/925),
[LezWatch/lwtv-underscores#930](https://github.com/LezWatch/lwtv-underscores/pull/930)). Like
`seasons` and `added`, they stay schema 1, and the sync requires both: it rejects a catalogue without
`airing`, or with a trope that lacks a known `category`. Phones can still hold a catalogue cached before
1.2.0, so the app alone reads a missing `airing` as `[]` and a missing or unknown `category` as `"na"`.

`all_day_reason` was added for [LezWatch/pwa#247](https://github.com/LezWatch/pwa/issues/247), WordPress
side in LezWatch.TV 8.4.1 ([LezWatch/lwtv-underscores#947](https://github.com/LezWatch/lwtv-underscores/issues/947),
[LezWatch/lwtv-underscores#948](https://github.com/LezWatch/lwtv-underscores/pull/948)). It stays schema 1.
WordPress sends it on every airing entry, but the sync doesn't require it: catalogues built before 8.4.1
lack it. The app reads a missing or unknown `all_day_reason` as unknown, and then uses wording that fits
both all-day cases.

## Availability

```json
{
  "schema_version": 1,
  "generated_at": "2026-11-23T18:00:00Z",
  "data_version": "beef3456",
  "attribution": {
    "text": "Streaming data from JustWatch.",
    "url": "https://www.justwatch.com/"
  },
  "services": {
    "netflix": { "name": "Netflix" }
  },
  "providers": {
    "8":    { "name": "Netflix", "service": "netflix", "logo": "/sample-netflix.jpg" },
    "1796": { "name": "Netflix Standard with Ads", "service": "netflix", "logo": "/sample-netflix-ads.jpg" }
  },
  "regions": {
    "US": { "name": "United States", "services": ["netflix", "max", "prime-video", "hulu"] }
  },
  "shows": {
    "90003": { "US": { "flatrate": [8] } }
  }
}
```

| Field | Notes |
|-------|-------|
| `attribution` | Required by TMDB/JustWatch wherever availability is shown. Since 0.0.9 the PWA renders its own "Powered by TMDB and JustWatch" credit instead of this text. |
| `services` | What a person picks on A1: one entry per streaming service, keyed by a stable slug. |
| `providers` | TMDB provider ids, each mapped to one `service`. This is the grouping map from #755: ad tiers and variants collapse into one service. A provider with `"service": null` is listed but can't be picked. `logo` is TMDB's `logo_path`. |
| `regions` | ISO 3166-1 alpha-2 codes. `services` is the A1 grid for that country, most-watched first; "Show all services" lists the rest from `services`. |
| `shows` | Show id → region → offer type → provider ids. Offer types are `flatrate`, `free`, `ads`, `rent`, `buy`. Empty types, regions and shows are left out to keep the file small. |

**What counts as "you can stream it" (A1):** a show matches when, in the user's region, any
provider under `flatrate`, `free` or `ads` maps to a service the user picked. `rent` and `buy`
are carried for a later "rent or buy" view but never make a show match.

The per-region TMDB link isn't stored: it is `https://www.themoviedb.org/tv/{tmdb_id}/watch?locale={region}`.

## How the screens use it

| Screen | Fields |
|--------|--------|
| A1 Region and services | `availability.regions`, `services`, `attribution` |
| A2 Tropes | `catalogue.terms.tropes`, `shows[].tropes` |
| A3 Safety filters | `queer_death`, `trigger` |
| A4 Show stars | `star`. The Black-star switch is greyed out when no show has `"anti"`. |
| A5, B1 List and home | `title`, `year_start`, `seasons`, `formats`, the user's matching service, `tropes`, `star`, `we_love`, `trigger`, `lwtv_score`; `added` for the list order only |
| B2, B3 Filter sheet, empty state | All of the above, counted on the phone |
| C1 Show detail | the above, plus `viewer_score` and `viewer_votes` |
| More like this | `tropes`, `genres`, `similar`, and each trope's `category` and `slug` (`none` never counts) |
| Tonight: On air this week (planned, 1.2.0) | `airing`, with each show's card fields and the user's matching service |

The sample files hold the design's made-up shows: the four on the list screens, plus one each
that the default filters hide (a queer death, an excluded trope, a High warning, a service the
user doesn't have), and one anti-star show.

## Decisions

Agreed on [LezWatch/pwa#35](https://github.com/LezWatch/pwa/issues/35), 2026-11-24.

1. **Two routes, no parameters, all regions in one file.** Accepted. If the availability
   file turns out too big, the fallback is one file per region at `/availability/{region}`,
   still requested only by the PWA server.
2. **`queer_death` comes from the `dead-queers` trope,** not `lezshows_dead_count > 0`.
   Accepted. The trope is the editorial call; the count includes characters who died
   off-screen or in a later spin-off.
3. **`trigger: null` stands for "No warning listed".** Accepted. There is no separate "none"
   value, because LezWatch.TV doesn't record "checked, nothing found".
   - Changed in review: the levels are WordPress's canonical slugs, `low`, `med` and `high`
     (the draft said `medium`), read the way the show page reads them. See `trigger` above.
4. **Scores are rounded to whole numbers,** as the screens show them. Accepted.
   `lezshows_the_score` is stored as a float, clamped to 0–100.
5. **`rent` and `buy` never count** toward "shows you can stream". Accepted.
6. **`services` and each region's list are curated** on the WordPress side, probably as
   `lez_watch_urls` terms. Accepted. Who maintains that list is still open on
   [LezWatch/lwtv-underscores#755](https://github.com/LezWatch/lwtv-underscores/issues/755).

## Not in version 1

- Characters per show (gender, sexuality, death cliché), item 4 of #755.
- Deep links into streaming apps.
- Anything about ratings: they go to the PWA's own ratings service, not WordPress.
