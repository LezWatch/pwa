# Watch list Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A per-device watch list mark. Watch-listed shows lead the Tonight screen (renamed This week) under "Your shows on air this week". Everything else airing is listed under "Other shows on your services".

**Architecture:** The list is stored under a new `watchlist` key in the existing `settings` IndexedDB store, because the database version is frozen at 2. `Marks` gains a `watchList` set. A pure helper splits `airingDays` output into "yours" and "others". `OnAir` is reused for both sections with different headings and opener prefixes.

**Tech Stack:** React + TypeScript, `idb`, Vitest + Testing Library (`fake-indexeddb` via `store/test-setup.ts`).

**Spec:** `docs/superpowers/specs/2026-12-31-watch-list-design.md`

**Branch:** branch `feat/watch-list` off `release/1.3.0`, and open the PR into `release/1.3.0`, not `production`.

## Global Constraints

- `DB_VERSION` stays `2`. No new object store.
- The watch list never leaves the device: no network calls, and it isn't counted in usage (`store/usage.ts`).
- The backup format stays `version: 1` / `schema: 1`. `watchlist` is an optional field.
- Watch list and Not for me exclude each other. The watch list never changes Watched, Liked or a rating, and none of those change it.
- Pressed states use `aria-pressed` and changing text, never color alone.
- Copy (exact):
  - The button: `Add to watch list` / `On your watch list`.
  - The help line: `Your watch list shows come first on This week.`
  - Section headings: `Your shows on air this week` and `Other shows on your services`.
  - Empty states: `Add shows to your watch list to see them here first.` (empty list), `None of your shows air this week.` (nothing on your list airs), `Nothing else on your services this week.`
  - Screen name: `This week`.
- The first day's label stays `Tonight · <date>`. Paths, route names and file names stay as they are.
- Run before each commit: `npm test -- <files>` and `npm run typecheck`.

## Review Focus

1. **Import over an existing watch list.** A device with a watch list imports a backup that has none. Afterwards the watch list must be empty, not the old one (Task 2 test `import replaces an existing watch list`).
2. **No region set, or availability not loaded (offline first run).** Other shows still lists station shows, not an empty section (Task 4 test `others keeps station shows without availability`).
3. **A show on the watch list is marked Not for me from another screen** (for example the More like this sheet). It must leave "Your shows" on the next read (Task 1 `setHidden removes from watch list`, Task 3 `readMarks drops hidden ids from watchList`).
4. **Going back from a show opened in "Your shows"** focuses that same row, not a row at the same index in Other shows (Task 5 test `back restores focus to a Your shows row`).
5. **A show that airs twice in the week** shows both airings in "Your shows", with no cap (Task 4 test `yours keeps every airing`).

---

### Task 1: Watch list store

**Files:**
- Create: `resources/js/store/watchlist.ts`, `resources/js/store/watchlist.test.ts`
- Modify: `resources/js/store/db.ts:49` (settings key and value types), `resources/js/store/shows.ts:125-138` (`setHidden`), `resources/js/store/index.ts` (exports)

**Interfaces:**
- Produces:
  - `export interface WatchListEntry { showId: number; addedAt: number }`
  - `export interface WatchListRecord { shows: WatchListEntry[] }` (in `db.ts`, next to `UsageRecord`'s import)
  - `isOnWatchList(showId: number): Promise<boolean>`
  - `listWatchList(): Promise<number[]>`, sorted ascending
  - `listWatchListRecords(): Promise<WatchListEntry[]>`
  - `setOnWatchList(showId: number, on: boolean): Promise<void>`. Adding clears Not for me. Adding a show that's already on the list keeps its `addedAt`.
  - `WATCHLIST_KEY = 'watchlist'`
- `LwtvSchema.settings` becomes `{ key: 'current' | 'usage' | 'watchlist'; value: Settings | UsageRecord | WatchListRecord }`.

- [ ] **Step 1: Write failing tests** in `watchlist.test.ts`, with the same `beforeEach` as `shows.test.ts`:
  - `setOnWatchList adds and lists a show`: add 7, then `isOnWatchList(7)` is `true` and `listWatchList()` is `[7]`.
  - `removing takes it off`: add, then remove, gives `[]`.
  - `adding twice keeps the first addedAt`.
  - `adding clears Not for me`: `setHidden(7, true)`, then `setOnWatchList(7, true)`, gives `isHidden(7) === false`.
  - `setHidden removes from watch list`: add 7, then `setHidden(7, true)`, gives `listWatchList()` `[]`.
  - `the watch list leaves Watched, Liked and the rating alone`: watched and liked, then add and remove, and both stay `true`.
  - `an invalid id throws ShowError` (0, -1, 1.5).
  - `does not touch Settings`: after adding, `getDb().get('settings','current')` equals what it was before.
- [ ] **Step 2: Run them.** `npm test -- resources/js/store/watchlist.test.ts` fails (module not found).
- [ ] **Step 3: Implement** `watchlist.ts` with `readDb`/`writeTx(['settings','hidden'], …)`, reusing `checkId` (export it from `shows.ts`). Update `setHidden` to open `['liked','hidden','settings']` and remove the id from the `watchlist` record when hiding. Update the schema types. Export the new names from `index.ts`.
- [ ] **Step 4: Run** `npm test -- resources/js/store && npm run typecheck`. They pass, including the existing `shows.test.ts` and `wipe.test.ts`.
- [ ] **Step 5: Commit** `feat(store): add an on-device watch list`.

### Task 2: Backup and import

**Files:**
- Modify: `resources/js/store/backup-format.ts:22-37`, `resources/js/store/backup.ts:25-60`, `resources/js/store/import.ts:20-24,120-133,165-185`
- Test: `resources/js/store/backup-format.test.ts`, `resources/js/store/import.test.ts`

**Interfaces:**
- Consumes: `WatchListEntry`, `WATCHLIST_KEY` (Task 1).
- Produces: `BackupPlaintext.watchlist?: Array<{ showId: number; addedAt: number }>`, sorted by `showId` on export.

- [ ] **Step 1: Write failing tests:**
  - `export includes the watch list`: add 3 and 9, export and decrypt, and `watchlist` is `[{showId:3,…},{showId:9,…}]`.
  - `import restores the watch list`.
  - `import replaces an existing watch list`: the device has 5 on its list, the backup has no `watchlist` field, and after import `listWatchList()` is `[]`.
  - `import drops a watch list entry that is also Not for me`: the backup has 4 in both lists, and the import succeeds with 4 hidden and off the watch list.
  - `import refuses a duplicate or invalid watch list id` (`BackupError('not-a-backup')`, the same code the `liked` checks give).
  - `import keeps the usage record` (an existing behavior, still true).
- [ ] **Step 2: Run them.** `npm test -- resources/js/store/import.test.ts resources/js/store/backup-format.test.ts` fails.
- [ ] **Step 3: Implement.** Export reads `settings` key `watchlist` in the existing read transaction. `validate` parses `plain.watchlist` (absent means `[]`) with `showId()`/`finite()`. It rejects duplicates, and quietly drops ids in `hiddenIds`. The import transaction deletes `watchlist`, then puts `{ shows }` when the list isn't empty.
- [ ] **Step 4: Run** `npm test -- resources/js/store && npm run typecheck`. They pass.
- [ ] **Step 5: Commit** `feat(backup): carry the watch list in backups`.

### Task 3: Marks

**Files:**
- Modify: `resources/js/app/results/marks.ts:7-60`
- Test: `resources/js/app/results/marks.test.ts` (create it if missing, or add to the existing marks tests)

**Interfaces:**
- Consumes: `listWatchList` (Task 1).
- Produces: `Marks.watchList: ReadonlySet<number>`, never containing a hidden id. `NO_MARKS.watchList` is an empty `Set`.

- [ ] **Step 1: Failing tests:**
  - `readMarks reads the watch list`.
  - `readMarks drops hidden ids from watchList`: write the record directly so it holds a hidden id.
- [ ] **Step 2: Run** them. They fail.
- [ ] **Step 3: Implement.** Add `listWatchList()` to the `Promise.all` and filter it by `hidden`. Fix every `Marks` literal that `tsc` flags (test helpers included).
- [ ] **Step 4: Run** `npm test && npm run typecheck`. They pass.
- [ ] **Step 5: Commit** `feat(marks): read the watch list with the other marks`.

### Task 4: Split the week into yours and others

**Files:**
- Modify: `resources/js/app/tonight/airing.ts` (a new export after `airingDays`), and the file's top comment
- Test: `resources/js/app/tonight/airing.test.ts`

**Interfaces:**
- Consumes: `AiringDay` and `airingDays` (as they are), `Marks.watchList` (Task 3), `showServices` (`results/filter.ts`).
- Produces:
  - `onYourServices(show: Show, a: Availability | null, s: Settings): boolean`. True when `a` is loaded and `showServices(show, a, s).length > 0`, or when `show.stations.length > 0`.
  - `splitWeek(days: AiringDay[], marks: Marks | null, a: Availability | null, s: Settings): { yours: AiringDay[]; others: AiringDay[] }`. `yours` holds rows whose show is in `marks.watchList`. `others` holds the remaining rows where `!marks.hidden.has(id) && onYourServices(…)`. Each side keeps day order and labels, and drops days left empty. With `marks === null`, `yours` is `[]` and `others` applies the services rule only.

- [ ] **Step 1: Failing tests**, using the file's fixtures (`alpha` has stations and Netflix, `beta` and `gamma` have neither, so give one a Netflix offer in a local availability):
  - `yours holds watch-listed shows, every service`: `beta` (no services) on the list shows up in `yours`.
  - `yours keeps every airing`: two `alpha` entries on different days give two rows.
  - `others leaves out watch-listed and Not for me shows`.
  - `others keeps a station show not on your services`.
  - `others drops a show with no station and none of your services`.
  - `others keeps station shows without availability` (`a = null`).
  - `empty days are dropped from each side`.
  - `day labels are kept`: today's day in `yours` still starts `Tonight · `.
- [ ] **Step 2: Run** `npm test -- resources/js/app/tonight/airing.test.ts`. It fails.
- [ ] **Step 3: Implement** `onYourServices` and `splitWeek`. Change the top comment, which says there are no filters, to describe the split.
- [ ] **Step 4: Run** it again. It passes.
- [ ] **Step 5: Commit** `feat(tonight): split the week into your shows and others`.

### Task 5: The This week layout

**Files:**
- Modify: `resources/js/app/tonight/OnAir.tsx:73-…`, `resources/js/app/screens/Tonight.tsx:18-22,141-146,230-305`, `resources/js/app/app.css` (one modifier class)
- Test: `resources/js/app/tonight/OnAir.test.tsx`, `resources/js/app/screens/Tonight.test.tsx`

**Interfaces:**
- Consumes: `splitWeek` (Task 4), `Marks.watchList`.
- Produces: the `OnAir` props become `{ days, marks?, onShow, id: string; heading: string; empty: string; prefix: 'mine' | 'air'; mine?: boolean }`. A row's opener is `` `${prefix}:${day.key}:${i}` ``. `mine` adds the `lw-app-tonight__row--mine` class (a light accent background in `app.css`). The `OPENER` regex in `Tonight.tsx` accepts `(air|mine):YYYY-MM-DD:n`.

- [ ] **Step 1: Failing tests:**
  - `OnAir.test.tsx`: `uses the given heading and empty text`, and `opener uses the prefix` (the `data-opener` starts with `mine:`).
  - `Tonight.test.tsx`:
    - `Your shows comes first`: heading order is h1, then `Your shows on air this week`, then `What are you in the mood for?`, then `Other shows on your services`.
    - `empty watch list line`: `Add shows to your watch list to see them here first.`
    - `none airing line`: the list isn't empty, but nothing on it airs, so `None of your shows air this week.`
    - `back restores focus to a Your shows row`: open a `mine:` row, go Back, and `document.activeElement` is that row.
- [ ] **Step 2: Run** `npm test -- resources/js/app/tonight/OnAir.test.tsx resources/js/app/screens/Tonight.test.tsx`. They fail.
- [ ] **Step 3: Implement.** In `Tonight.tsx`, memo `splitWeek(days, marks, availability, settings)`. Render "Your shows" right after the header. Its empty text is the empty-list line when `marks?.watchList.size === 0`, and the none-airing line otherwise. Render "Other shows" where `OnAir` is now. Before marks load, render no "Your shows" body, so the wrong empty line never flashes. Update the existing On air tests whose heading or unfiltered expectations change.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. They pass.
- [ ] **Step 5: Commit** `feat(tonight): lead with your shows on air this week`.

### Task 6: The detail screen button

**Files:**
- Modify: `resources/js/app/screens/ShowDetail.tsx` (state next to `liked` at about :85, the load at :137, the button above the Watched toggle at about :360)
- Test: `resources/js/app/screens/ShowDetail.test.tsx`

**Interfaces:**
- Consumes: `isOnWatchList`, `setOnWatchList` (Task 1).

- [ ] **Step 1: Failing tests:**
  - `the watch list button toggles`: the button named `Add to watch list` has `aria-pressed="false"`. Click it, and it's named `On your watch list` with `aria-pressed="true"`, and `isOnWatchList(id)` is true.
  - `the help line shows`: `Your watch list shows come first on This week.`
  - `Not for me turns the watch list off on screen`.
  - `adding to the watch list clears Not for me on screen`.
  - `the button waits for the device`: it's absent until the read resolves.
- [ ] **Step 2: Run** `npm test -- resources/js/app/screens/ShowDetail.test.tsx`. It fails.
- [ ] **Step 3: Implement.** Add a `watchListed: boolean | null` state, loaded in the existing `Promise.all`. Show a full-width toggle (`className="lw-app-watchlist"`, a bookmark icon, then a `CheckIcon` when on) above the Watched button. On a write error, show the same `Alert` pattern as `watchError`. `toggleHidden` sets `watchListed` to false when it hides the show.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. They pass.
- [ ] **Step 5: Commit** `feat(show): add to watch list from the show page`.

### Task 7: Rename Tonight to This week

**Files:**
- Modify: `resources/js/app/screens/Tonight.tsx:232` (h1), `resources/js/app/results/BottomNav.tsx:55`, `resources/js/app/router.ts:116`, `resources/js/app/tonight/TonightList.tsx:79` (`aria-label="Back to This week"`), `resources/js/app/content/help.md:24-28`
- Test: update `App.test.tsx`, `Help.test.tsx`, `TonightNew.test.tsx`, `TonightRewatch.test.tsx`, `Tonight.test.tsx`, `parts.test.tsx`, `router.test.ts`, `ShowDetail.test.tsx`, and any others `grep -rn "'Tonight'" resources/js/app` finds

- [ ] **Step 1: Update the tests first** so they expect `This week` (headings, nav link, `history.state.title`, nav item list `['This week', 'Shows', 'Filters', 'Settings', 'Help']`). Keep assertions on the `Tonight · ` day label as they are.
- [ ] **Step 2: Run** `npm test`. Those tests fail.
- [ ] **Step 3: Change the strings.** Rewrite the help section as `## What is "This week" for?`, covering the three choices, the watch list ("Add a show to your watch list from its page and its new episodes come first."), and that Other shows lists shows on your services or on TV.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build:assets`. All pass.
- [ ] **Step 5: Commit** `feat(tonight): call the screen This week`.

### Task 8: Changelog and PR

- [ ] Add an Unreleased entry to `CHANGELOG.md` in the file's existing format: watch list, This week, and Other shows now limited to your services or TV.
- [ ] Run `npm test && npm run typecheck`. They pass.
- [ ] Commit `docs(changelog): watch list for 1.3.0`, then open the PR into `release/1.3.0`.
