# Tonight

**Date:** 2026-12-30
**Part of:** the "what do I watch tonight" work, pieces 5 and 6 of 6, for PWA 1.2.0.
**Mockups:** [PWA Tonight: where results open](https://claude.ai/artifact/4xz3pXg2i2ZWiAHwUU81uz) (option B chosen) and the first [Tonight home screen mockup](https://claude.ai/artifact/FXWhJYMQMJqUY8pf4VF6Un).

## Why

People open the app to answer one question: *what do I watch tonight?* Mika boiled that down to three answers:

1. Something new I haven't seen, like what I've loved.
2. Something I can rewatch for comfort: a show that has ended, or has 10 or more seasons.
3. A random "surprise me".

Today the first screen is the Shows list with its filters. It's good for browsing but it can't answer that question. Tonight becomes the first screen and answers it directly. It also shows what's airing this week, from the site's calendar data.

## The six pieces, for context

1. Liked and Not for me marks (shipped in 1.1.0)
2. Title search (1.1.0)
3. The "Shows you've loved" setup step (1.1.0)
4. Similarity and More like this (1.1.0, with category weights in 1.2.0)
5. **The Tonight home screen and its three choices** (this doc)
6. **On air this week** (this doc)

## Goals

- Tonight is the first screen: `/`.
- Three choices: Something new, A comfort rewatch, Surprise me.
- On air this week, below the choices.
- The bottom nav has five tabs: Tonight · Shows · Filters · Settings · Help.
- Everything is worked out on the phone. Nothing about what a person liked, watched or picked leaves the device.

## Non-goals

- No new server endpoints. The catalogue already carries `airing` and trope categories (#229).
- No changes to the Shows list's own behaviour, apart from moving it to `/shows`.
- No accounts, no sync of likes between devices.
- No notifications or reminders for airing episodes.
- No penalty for shows with bad tropes that your liked shows don't share. That stays a possible later idea.

## Anti-goals

- Tonight must never offer a show the person marked Not for me.
- "Something new" must never offer a show they've watched.
- Tonight must not feel empty for someone who hasn't liked anything yet.
- Times must never be shown in the site's time zone or UTC. They are always the phone's local time.

## Decided in the conversation

- **Tonight is the home screen** (option C, 2026-12-23), with five tabs in this order: Tonight · Shows · Filters · Settings · Help.
- **Results open on their own screen** (option B, 2026-12-30). Something new and A comfort rewatch each open a list screen, with a back link to Tonight. Surprise me stays on Tonight as one card with "See the show" and "Try another".
- **Which shows each choice draws from** (2026-12-30):

| Choice | Draws from | Filters |
|---|---|---|
| Something new | shows not watched, ranked against the liked set | all of the person's filters and services, and Not for me |
| Surprise me | the same pool as Something new, picked at random | the same |
| Comfort rewatch | watched and liked shows that have ended or have 10+ seasons | Not for me only. Where it streams shows as a badge, not a filter. |

- **On air this week shows every episode airing, unfiltered** (2026-12-23), with an "Also on [service]" badge when it streams on one of the person's services. Times are in the phone's local time.

## Approaches considered

**Where Tonight lives** (2026-12-23):

- **A. A section at the top of the Shows list.** This is the least routing work, but the list's filters and sort fight with the three choices for the top of the screen.
- **B. A sixth tab.** It keeps the list as home, but the answer to "what tonight" is one tap away from where people land.
- **C. Tonight is home, and the list moves to the Shows tab.** Chosen. It leads with the question the app is for, and the list is still one tap away.

**Where results open** (2026-12-30):

- **A. In place, under the tapped choice.** This keeps everything on one screen, but pushes On air this week down and only fits about three picks.
- **B. Its own screen per choice.** Chosen. Tonight stays short, and the list gets full cards and Show more. It costs one Back step.

## What's there today

- `resources/js/app/screens/Home.tsx` is the Shows list at `/`, with the filter sheet, Hiding line and sort.
- `resources/js/app/results/BottomNav.tsx` has four tabs: Shows, Filters, Help, Settings. Filters on another screen goes to `/` and opens the sheet there (`OPEN_FILTERS_STATE`).
- `resources/js/app/router.ts` parses routes by hand. New shell routes must also be added to `SHELL_ROUTE` in `resources/js/sw-routing.js`, to `routes/web.php`, and to `tests/Feature/AppShellTest.php`.
- `resources/js/app/similar/rank.ts` has `rankSimilar(prepared, seeds, { eligible })`, which returns hits with `because` (the seed that contributed most) and `shared` (up to two term names). Trope weights follow categories (#230).
- `resources/js/app/results/marks.ts` has `readMarks()` → `watched`, `liked` (effective liked), `hidden`, `ratings` and `lowRated`.
- `resources/js/app/results/filter.ts` has `filterShows(c, a, s, marks)` (filters plus streaming), `passesFilters` and `showServices(show, a, s)`.
- `catalogue.airing` has today plus the next 7 days in site time. Each entry has `show_id`, `airs_at` (UTC), `air_date`, `season`, `episode`, `episode_title` and `all_day`. Older cached catalogues read as `[]`.

## Design

### Routes and nav

| Route | Screen |
|---|---|
| `/` | Tonight |
| `/shows` | The Shows list (today's `Home`, unchanged apart from the address) |
| `/tonight/new` | Something new |
| `/tonight/rewatch` | A comfort rewatch |

- **BottomNav** gets five tabs in this order: Tonight (moon icon, as in the mockup) · Shows · Filters · Settings · Help.
  - Tonight is current on `/`, `/tonight/new` and `/tonight/rewatch`.
  - Shows is current on `/shows`, `/search` and `/show/:id`, as it is today for `/`.
  - Filters always goes to `/shows` and opens the sheet there. That's today's `OPEN_FILTERS_STATE` behaviour, with the target moved from `/` to `/shows`.
- **Everything that means "the Shows list" moves from `/` to `/shows`:**
  - `backToList()` and `leaveSearch()`;
  - "Browse all shows" on Tonight;
  - setup's last step: finishing setup lands on Tonight (`/`), since that's the new home;
  - Settings' "Open filters";
  - Not for me's back link, if it points at the list.
- **A show opened from Tonight's lists:** Back returns to that list screen at the same scroll position. This uses the same pattern `/search` uses (#210), not the Shows list's.

### Tonight (`/`)

Top to bottom, as in the mockups:

1. **Header:** "Tonight", then a line with the region and services, as the Shows list shows them today.
2. **"What are you in the mood for?"** and three choices. Each is a large row with an icon, a title and a count line:
   - **Something new, like what I love**, linking to `/tonight/new`. Count line: "Based on N shows you liked". With nothing liked, see Cold start.
   - **A comfort rewatch**, linking to `/tonight/rewatch`. Count line: "N finished or long-running favourites". With none, "Shows you watch and like will show up here", and it still opens its screen, which explains.
   - **Surprise me**, a button. Count line: "One pick from N shows on your services". Tapping it shows the Surprise card right under it, and tapping again hides it.
3. **The Surprise card:** the show's title, a meta line, **See the show** (link to `/show/:id`) and **Try another**.
4. **Browse all shows**, linking to `/shows`.
5. **On air this week** (below).

The counts and the Surprise pool are worked out once the catalogue, availability and marks have loaded. Until then the choices show without count lines, and Surprise me is disabled with "Loading…".

### Something new (`/tonight/new`)

- **Seeds:** `marks.liked`.
- **Candidates:** `filterShows(c, a, { ...s, ratedOnly: false }, marks)`, minus `marks.watched` (always, even when "Hide watched" is off, because this list is for new shows) and minus seeds. Not for me is already left out by `passesFilters`.
  - "Only shows I've rated" (`ratedOnly`) is ignored here. It's a way of browsing the Shows list, not a taste filter, and with it on `filterShows` returns only rated shows, which are all watched, so the list would always be empty (my call).
- **Order:** `rankSimilar(prepareSimilar(c), marks.liked, { eligible })`, where `eligible` is the candidate set above. Editor-picked shows come first, then by score, as on the show page.
- **Each card** reuses the Shows list's `ShowCard` with its usual meta line and service badge, plus a "why" line: "Because you liked {because's title}", then " · {shared names}" when `shared` isn't empty.
- **Paging:** 20 cards, then Show more adds 20, as the Shows list does.
- **Header:** a back link "Tonight", the title "Something new, like what I love", and "N shows on your services, closest first. Based on M shows you liked."
- **No hits** (everything liked is filtered out, or nothing shares a genre or trope): "Nothing new matches what you liked with your filters." with a link to Filters (`/shows` with the sheet open).

### A comfort rewatch (`/tonight/rewatch`)

- **Which shows:** in `marks.watched` AND in `marks.liked`, AND either ended or long-running:
  - **ended:** `on_air` is false and `year_end` is not null and is at or before the current year;
  - **long-running:** `seasons` is at least 10, on air or not.
- **Leaves out:** `marks.hidden`. No other filter applies, and neither does streaming.
- **Order:** rating first (Love before Like, then shows that are Liked but not rated), then the most recent rating or like first, then `byName`. A person's strongest favourites lead.
- **Each card** reuses `ShowCard`, with a status line: "Ended 2021 · 4 seasons", or "Still on · 22 seasons". The service badge shows where it streams on the person's services, or "Not on your services".
- **Empty:** "Shows you've watched and liked show up here once they've ended or have 10 seasons or more." with a link to Browse all shows.
- **Not paged:** it's the person's own list, and short.

### Surprise me

- **Pool:** the same candidate set as Something new: filters (with `ratedOnly` ignored, as there), streaming, not watched, not Not for me. It is not limited to similar shows, so it works with nothing liked.
- **Pick:** uniformly at random from the pool. "Try another" picks again, never the show currently shown, and avoids repeats until the pool has been through once.
- **Back from "See the show"** brings the same card back, open, with the same pick, and Try another still avoids the picks already shown (my call). The current pick, the picks already shown and Tonight's scroll position are kept in Tonight's history entry, as `/search` keeps its place. A fresh visit to Tonight (the tab, or a reload) starts with the card closed and a new pool.
- **Empty pool:** the card says "Nothing on your services matches your filters." with a link to Filters.
- **Card meta:** the Shows list's card meta line (service, star, score, warning).

### Cold start (nothing liked yet)

- Something new's count line reads "Like a few shows to get picks", and its screen shows an explanation plus a button to **Shows you've loved** (the Settings entry from piece 3). Under that, it shows Shows We Love from the candidate set, ordered as the Shows list orders them, so the screen is never empty.
- A comfort rewatch is also empty then; its empty text covers it.
- Surprise me works as normal.

### On air this week (piece 6)

- **Source:** `catalogue.airing`. Older cached catalogues have `[]`, and then the section reads "Nothing airing this week that we track."
- **Which entries:** all of them. No filters, no services, and not even Not for me. Mika's call: the list is short, and it's about what's on, not a recommendation.
- **Days:** entries are grouped by the day they air in the phone's local time:
  - a timed entry by `airs_at`, converted to the phone's time zone;
  - an all-day entry by `air_date` as given, never converted, because converting midnight could move it to the day before.
- Each day heading uses `Intl.DateTimeFormat` with the device locale (for example "Fri 1 Jan"), and today's heading is "Tonight · Wed 30 Dec".
- **Leaves out:** days entirely in the past on the phone. The server's window is in site time, so a phone far from the site can see an entry from yesterday; those are dropped.
- **Each row:**
  - time: local `h:mm a` via `Intl`, or "All day";
  - show title;
  - "S{season} E{episode}", or "New episode" when either is null;
  - " · Premiere" when `episode === 1`;
  - the episode title when there is one;
  - the show's first station name.
  - The "Also on {service}" badge shows when `showServices(show, a, s)` isn't empty, using the first service.
  - The whole row links to `/show/:id`.
- **Order:** within a day, `airs_at`, then the title. All-day entries come first in their day.

### Usage and privacy

- A new weekly usage flag, `tonight`, records that any Tonight choice was opened that week. This follows the pattern of `search` in `resources/js/store/usage.ts`, and needs a line in `docs/privacy/` like the one added for search (my call, see below).
- Nothing about which shows were liked, picked or shown is recorded or sent.

### Copy

All strings are in this doc. Help (`resources/js/app/content/help.md`) gets a short "Tonight" section covering the three choices and On air this week, and the Shows section's opening line is updated now that Shows isn't the first screen.

## Testing

- **Pure functions, unit-tested:**
  - `newPicks(c, a, s, marks)`;
  - `rewatchShows(c, a, s, marks, year)`;
  - `surprisePool(c, a, s, marks)`;
  - `airingDays(airing, catalogue, a, s, now, timeZone)`.
  Each one's rules above get a case: Not for me, watched, ended vs. long-running, the year boundary, all-day vs. timed, and past days dropped.
- **Time zones:** `airingDays` takes `timeZone` as a parameter, so tests can cover a phone far from the site (Sydney and Los Angeles), plus the midnight all-day case.
- **Screens, tested with Testing Library:**
  - Tonight's loading, normal and cold-start states;
  - Surprise's Try another never repeating the current pick, and Back from See the show bringing the same card back;
  - Something new and Surprise me with "Only shows I've rated" on still offering shows;
  - the two list screens, including their empty states;
  - Back from a show returning to the list's place.
- **Router and nav:**
  - the new routes;
  - `/shows` holding everything that used to be at `/`;
  - Filters going to `/shows`;
  - the right tab being current on each route.
- **Server:** `AppShellTest` and the service worker's route list include `/shows`, `/tonight/new` and `/tonight/rewatch`.
- **Phone layout:** a 360 px check of Tonight and both list screens, recorded in the runbook like earlier pieces.

## Calls I made (for Mika to check)

- The new addresses: `/shows`, `/tonight/new`, `/tonight/rewatch`.
- Finishing setup lands on Tonight.
- Comfort rewatch order: rating, then most recent, then name.
- Surprise me ignores similarity, and avoids repeats until the pool has been through once.
- Something new and Surprise me ignore "Only shows I've rated".
- Back from a Surprise pick brings the same card back.
- Cold start points to Shows you've loved and fills with Shows We Love.
- On air: past days dropped, all-day entries first in their day, "Premiere" on episode 1, the first station shown.
- A new `tonight` weekly usage flag, with a privacy note.

## Left to the builder

- Component split and file names, under `resources/js/app/tonight/`.
- Exact icon artwork, matching the mockup.
- How the screens share loading the catalogue, availability and marks with Home, without reading them twice.
- Release notes. 1.2.0 moves the home screen, so testers should be told that the list is now under Shows.
