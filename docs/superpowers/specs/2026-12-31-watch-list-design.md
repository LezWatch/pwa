# Watch list

**Date:** 2026-12-31
**Release:** PWA 1.3.0
**Builds on:** [Tonight](2026-12-30-tonight-design.md) (1.2.0), [Liked and Not for me marks](2026-12-23-liked-and-not-for-me-marks-design.md) (1.1.0).

## Why

A user asked for "a watch list and the option to add shows to that watch list". Mika's reading of what a watch list is for: *these are the shows I follow, so Tonight should put them first.* It isn't a to-watch queue. It's the short list of shows someone is keeping up with, and the payoff is opening the app and seeing straight away when those shows air this week.

Success: someone adds The Pitt and Yellowjackets, opens the app, and the first thing they see is "Monday: The Pitt, Tuesday: Yellowjackets", ahead of everything else on air.

## Goals

- A watch list mark, separate from Watched, Liked, ratings and Not for me.
- An "Add to watch list" button on the show detail screen.
- On air splits in two: **Your shows on air this week** (watch-listed shows) at the top of the screen, and **Other shows on your services** below the mood choices.
- The screen now called Tonight is renamed **This week**, since it shows the whole week, not just tonight.
- The watch list stays on the device and goes into the backup, like every other mark.

## Non-goals

- No server changes. The watch list never leaves the device and is not counted in the anonymous usage counts.
- No reminders or notifications when a show airs.
- No use of the watch list in Something new, A comfort rewatch, Surprise me or More like this ranking. (A possible later idea.)
- No sorting or filtering of the Shows list by watch list.
- No ordering within the watch list. Order on screen comes from air time.

## Anti-goals

- The watch list must not quietly change Liked, Watched or a rating. Adding a show to the watch list is not a judgement on it.
- "Your shows" must never hide any of your shows. There's no cap: if you follow 10 shows and all 10 air this week, all 10 are listed, every airing, grouped by day (Mika's call). The mood choices always come right after that section, never below the whole week.

## Constraints

- **The database version is frozen at 2** (`resources/js/store/db.ts:8`). A cached older build can't open a newer database, so no new object store. The watch list goes under a new key, `watchlist`, in the existing `settings` store, the same way the usage counts use the `usage` key. The value holds the show ids, each with when it was added: `{ shows: Array<{ showId: number; addedAt: number }> }`.
- **The backup reads only `settings.current`**, so the watch list needs its own optional `watchlist` field in the backup format (`resources/js/store/backup-format.ts`). That field is optional, as `liked` and `hidden` were, and the format stays version 1. Older backups without it import as an empty watch list. Import validates each entry the way it validates `liked`. If a backup has a show both on the watch list and marked Not for me, import drops the watch list entry and keeps the rest of the file, the same way it quietly drops a Liked mark on a rated show. *(Claude's call.)*
- **Import must replace the `watchlist` key explicitly.** `import.ts` deletes only `settings.current` on purpose, so the `usage` record survives. Left alone, an old watch list would survive an import too. Import deletes `watchlist` and writes the backup's in the same transaction.
- **Wipe/delete my data** already clears every store in full (`wipe.ts`), so nothing extra is needed there.
- `LwtvSchema.settings.key` in `db.ts` gains `'watchlist'`, and `setHidden`'s transaction adds `settings`.
- Every write goes through `writeTx` with the wipe guards, like the other marks.
- Screen-reader rule from `app.css`: a pressed state isn't shown by color alone. The button uses `aria-pressed`, and its text changes.

## Approaches considered

1. **Its own mark (chosen).** A separate "Add to watch list" toggle. You can follow a show you've only just started or haven't rated, and a show you loved but dropped doesn't take up the top of the screen. The cost is one more control on the detail screen.
2. **It comes from the existing marks.** Liked and Love-rated shows count as "your shows" automatically. There's nothing new to click, but "I liked it" isn't "I'm keeping up with it", and you can't follow a show you haven't judged yet. Mika chose option 1.

For storage, a new `watchlist` object store would be the natural shape, but the frozen database version rules it out (see Constraints).

## The design

### Rules between the marks

- The watch list is independent of Watched, Liked and ratings. Setting or clearing any of those leaves the watch list alone, and the other way round.
- **Watch list and Not for me exclude each other**, the same way Liked and Not for me do. Adding a show to the watch list clears Not for me, and marking a show Not for me removes it from the watch list. *(Claude's call, following the Liked rule.)*

### Store (`resources/js/store`)

New functions alongside the other marks in `shows.ts` (or a new `watchlist.ts`, builder's choice): `isOnWatchList(id)`, `listWatchList()`, `setOnWatchList(id, on)`. `setHidden(id, true)` also removes the id from the watch list, in the same transaction. `Marks` (`resources/js/app/results/marks.ts`) gets a `watchList: ReadonlySet<number>` so This week can read it in one go.

### Show detail screen

- A full-width toggle button **above** "Mark as watched": a bookmark icon and "Add to watch list". Once pressed, a check icon and "On your watch list", in the success color, with `aria-pressed="true"`. *(Claude's call: it sits apart from Liked and Not for me because you can follow a show before watching it.)*
- One line of help under it: "Your watch list shows come first on This week."
- It shows only once the device has answered, the same as the Liked row, so it never flashes the wrong state.
- When Not for me is turned on, the button turns off on screen at the same moment.

### This week (was Tonight)

Top to bottom:

1. Header: **This week**, with the existing region and services line.
2. **Your shows on air this week.** Watch-listed shows airing from today through the next 7 days, grouped by day, using the same rows as On air today (time, episode, station or service, marks, LWTV score). The rows get a light accent background so they stand apart. *(Claude's call.)*
   - If the watch list is empty: one line, "Add shows to your watch list to see them here first." *(Claude's call.)*
   - If none of the watch-listed shows air this week: "None of your shows air this week."
   - So the section always shows, which tells people the feature exists.
3. **What are you in the mood for?**: the three choices and Browse all shows, unchanged.
4. **Other shows on your services.** Everything else airing this week, **limited to shows on the person's services**. That's a change: On air today lists every entry with no filters. Watch-listed shows are left out here, since they're already listed above. Not for me shows are left out too. *(Claude's call. On air shows them today with a "Not for me" pill, but this list is now "shows for you".)*
   - **What "on your services" means (Mika's call):** a show counts if it streams on one of the person's services in their region (`showServices`, `results/filter.ts`) **or** it has a TV station (`show.stations` isn't empty). Broadcast shows like 9-1-1 on ABC stay in. Because stations come from the catalogue, the list still works when no region is set or availability hasn't loaded: it shows the station shows, then fills in streaming shows once availability arrives.
   - If nothing is left: "Nothing else on your services this week."

A watch-listed show shows in "Your shows" whatever service it's on. Following it is the stronger signal.

Both lists cover the same days as On air today: every `airing` entry from today on, which the catalogue already limits to today through the next 7 days. The code adds no cutoff of its own. *(Claude's call.)*

Back-to-the-row focus (`air:<day>:<index>` in `Tonight.tsx`) needs a different key prefix for each list, so returning from a show lands on the right row.

### Rename: Tonight → This week

- The screen title, the bottom nav tab, the page title, the Help text, the "Back to Tonight" label (`TonightList.tsx`) and the route title (`router.ts`) all change from "Tonight" to "This week".
- The first day's label stays **"Tonight · Mon 5 Jan"**, since that row really is tonight.
- **The paths stay the same** (`/`, `/tonight/new`, `/tonight/rewatch`), along with the code names (`Tonight.tsx`, `tonight/`, route names). Renaming paths would break saved links and the service worker's cached routes for no gain a user can see. *(Claude's call.)*

## Left to the builder

- File layout for the store functions, and whether `airingDays` takes a filter or the split happens in a new helper next to it.
- Exact wording of the empty-state lines. Keep them short.
- Test layout, following the existing `*.test.ts(x)` next to each file.
