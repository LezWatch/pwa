# Liked and Not-for-me Marks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add two marks that stay on the device, Liked and Not for me. They're stored in IndexedDB v2, backed up, and wiped with everything else, and they're set from the show page. Not-for-me shows are left out of the list, counted in the Hiding line, and can be undone from a new Settings screen.

**Architecture:** `DB_VERSION` goes to 2 with two new stores, `liked` and `hidden`, keyed by `showId` like `watched`. `store/shows.ts` owns every rule linking the marks, each inside one `writeTx`. `Marks` carries the *effective* liked set and the hidden set. The filters, the Hiding line, the show page and the new `/settings/not-for-me` screen read those.

**Tech Stack:** TypeScript, React, `idb`, Vitest with fake-indexeddb, Laravel routes and PHPUnit (one route), service-worker routing.

**Spec:** `docs/superpowers/specs/2026-12-23-liked-and-not-for-me-marks-design.md`

## Global Constraints

- Neither mark is ever sent to a server or counted in the usage counts. A Liked tap on an unwatched show does **not** call `noteFeature('watched')`.
- `DB_VERSION = 2`. The backup format stays **version 1**, with `schema: 1`.
- The UI always says "Not for me". The code says `hidden`.
- Effective liked = (rated 4 Like or 5 Love) OR (stored Liked AND no rating), minus anything hidden.
- Not-for-me never hides a show from "Only shows I've rated" (`ratedShows`).
- Each touch target is 44px or more.
- Commit messages follow Commitlint and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Branch:** off the next `release/x.y.z` branch (memory: never off `production`). Ask the user for its name before Task 1 if it doesn't exist yet. PR into it.

## Review Focus

1. **A double tap on Liked it or Not for me** should change the state once, not flip it back. These go through the same `saving` guard as Mark as watched (Task 6 test).
2. **Un-marking watched on a show that's Liked but not rated** should make no ratings-server call, and should drop Liked (Task 6 test).
3. **Opening a Not-for-me show's page by direct link** (`/show/:id`) should show the page, with the "Undo" line (Task 6 test).
4. **Undoing a mark in Settings and then going to Shows** should bring the show back, because Home re-reads marks on mount (Task 5 test).
5. **No region saved, or every hidden show already hidden by other filters** should give a Hiding count of 0 and no Not-for-me text (Task 5 test).

---

### Task 1: Database v2 with `liked` and `hidden` stores

**Files:**
- Modify: `resources/js/store/db.ts` (the `DB_VERSION` comment, `STORES`, record types, `LwtvSchema`, `upgrade`)
- Test: `resources/js/store/db-upgrade.test.ts` (create), `resources/js/store/wipe.test.ts`

**Interfaces:**
- Produces: `DB_VERSION = 2`, `STORES = ['settings','watched','ratings','identity','liked','hidden']`, `interface LikedRecord { showId: number; likedAt: number }`, `interface HiddenRecord { showId: number; hiddenAt: number }`, and schema entries `liked: { key: number; value: LikedRecord }` and `hidden: { key: number; value: HiddenRecord }`

- [ ] **Step 1: Write the failing tests** in `db-upgrade.test.ts`:
  - `upgrade from v1 keeps watched, ratings and settings and adds empty liked and hidden`: open `lwtv` at version 1 with `openDB` directly, creating the four v1 stores and putting one watched, one rating and the `current` settings. Close it, then call `getDb()`. Expect the three records to be unchanged, `db.version === 2`, `db.objectStoreNames` to contain `liked` and `hidden`, and `await db.count('liked') === 0`.
  - `a fresh install opens at v2 with all six stores`.
  - In `wipe.test.ts`, add `wipeEverything clears liked and hidden`: put one record in each, wipe, and expect both counts to be 0.
- [ ] **Step 2: Run** `npx vitest run resources/js/store/db-upgrade.test.ts resources/js/store/wipe.test.ts`. Expected: FAIL (there's no `liked` store).
- [ ] **Step 3: Implement.** Change `upgrade(db)` to `upgrade(db, oldVersion)`. Under `if (oldVersion < 1)`, create the four existing stores as today. Under `if (oldVersion < 2)`, create `liked` and `hidden` with `{ keyPath: 'showId' }`. Rewrite the `DB_VERSION` comment to say: raised to 2 on purpose before release (testers told to close and reopen once); the rule against raising it holds again after release, and new state otherwise goes under a new key.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: all pass. Existing tests that list `STORES` may need the two names added.
- [ ] **Step 5: Commit** `feat(store): raise the database to v2 with liked and hidden stores`

### Task 2: The marks' store API and its rules

**Files:**
- Modify: `resources/js/store/shows.ts`, `resources/js/store/index.ts`
- Test: `resources/js/store/shows.test.ts`

**Interfaces:**
- Consumes: Task 1's stores
- Produces (exported from `store/index.ts`): `isLiked(showId: number): Promise<boolean>`, `listLiked(): Promise<number[]>` (ascending), `setLiked(showId: number, liked: boolean): Promise<void>`, `isHidden(showId: number): Promise<boolean>`, `listHidden(): Promise<number[]>` (ascending), `setHidden(showId: number, hidden: boolean): Promise<void>`

- [ ] **Step 1: Write the failing tests**, one per rule in the spec's table:
  - `setLiked(true) on an unwatched show also marks it watched`: expect `isWatched(7)` and `isLiked(7)` to be true.
  - `setLiked(true) removes Not for me`: `setHidden(7,true)`, then `setLiked(7,true)`, then expect `isHidden(7)` to be false.
  - `setLiked(false) removes only Liked`: watched stays true.
  - `setWatched(false) removes Liked`.
  - `setRating removes the stored Liked mark`: `setLiked(7,true)`, then `setRating(7,5)`, then expect `isLiked(7)` to be false and the rating to be 5.
  - `setHidden(true) removes Liked and keeps watched and the rating`.
  - `setHidden(false) removes only Not for me`.
  - `setLiked(true) again keeps the original likedAt` (the same pattern as the watched test).
  - `setLiked and setHidden reject an invalid id with ShowError` (`0`, `-1`, `1.5`).
- [ ] **Step 2: Run** `npx vitest run resources/js/store/shows.test.ts`. Expected: FAIL (not exported).
- [ ] **Step 3: Implement.** Each setter is one `writeTx` over every store it touches: `setLiked` over `['watched','liked','hidden']`, `setHidden` over `['liked','hidden']`. Widen `setWatched` to `['watched','ratings','liked']` and `setRating` to `['watched','ratings','liked']`. A re-set keeps the existing record, as `setWatched` does. Add the six exports to `index.ts`.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Add one paragraph to `docs/privacy/ratings.md`**, after "### What is not stored" or at the end of the Ratings section: *"Liked and Not for me are kept only on your phone and in your encrypted backup. They are never sent to us and are not counted anywhere."*
- [ ] **Step 6: Commit** `feat(store): add Liked and Not for me marks`

### Task 3: Backup and import

**Files:**
- Modify: `resources/js/store/backup-format.ts` (`BackupPlaintext`), `resources/js/store/backup.ts`, `resources/js/store/import.ts`
- Test: `resources/js/store/import.test.ts`

**Interfaces:**
- Consumes: Task 1's stores
- Produces: `BackupPlaintext` gains `liked?: Array<{ showId: number; likedAt: number }>` and `hidden?: Array<{ showId: number; hiddenAt: number }>`

- [ ] **Step 1: Write the failing tests**, using the file's existing helpers for building and encrypting a plaintext:
  - `round trip keeps liked and hidden`: export, wipe, import, and expect `listLiked()` and `listHidden()` to match.
  - `a backup without liked or hidden imports with both empty`, and clears marks that were on the device.
  - `rejects a liked entry for a show not in watched` → `invalid-contents`.
  - `rejects a show in both liked and hidden` → `invalid-contents`.
  - `rejects duplicate ids, non-integer ids and non-finite times in liked and hidden` → `invalid-contents`.
  - `drops a liked entry for a rated show and imports the rest`: watched 7, rated 7 = 5, liked 7 → import succeeds, `isLiked(7)` is false and `getRating(7)` is 5.
- [ ] **Step 2: Run** `npx vitest run resources/js/store/import.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Export:** the one readonly transaction also reads `liked` and `hidden`, and writes them sorted by `showId`.
  - **Validate:** an absent key means `[]`. Don't use `list()` for an absent key, because it rejects non-arrays, but do use it for a present one. Check the same way `watched` is checked, then apply the two cross-checks and the drop-if-rated rule. Add `liked` and `hidden` to `Validated`.
  - **Import:** the transaction gains `'liked','hidden'`, clears both, and puts the validated entries.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(backup): back up and restore Liked and Not for me`

### Task 4: The `/settings/not-for-me` screen

**Files:**
- Modify: `resources/js/app/router.ts`, `resources/js/app/router.test.ts`, `resources/js/sw-routing.js` (`SHELL_ROUTE`), `resources/js/sw-routing.test.ts`, `routes/web.php`, `tests/Feature/AppShellTest.php`, `resources/js/app/App.tsx`, `resources/js/app/screens/Settings.tsx`
- Create: `resources/js/app/screens/NotForMe.tsx`, `resources/js/app/screens/NotForMe.test.tsx`

**Interfaces:**
- Consumes: `listHidden`, `setHidden` (Task 2), `loadCatalogue` and `OfflineError` (`app/data.ts`)
- Produces: `Route` gains `{ name: 'not-for-me' }`, with the path `/settings/not-for-me`. `NotForMe({ settings }: { settings: Settings })`. BottomNav gets `current="settings"` on this screen.

- [ ] **Step 1: Write the failing tests:**
  - **router:** `parseRoute('/settings/not-for-me')` → `{ name: 'not-for-me' }`; `routePath` round-trips; `resolveRoute` sends unfinished setup to step 1, as other routes do.
  - **sw-routing:** `/settings/not-for-me` is a shell route, and `/settings/other` isn't.
  - **AppShellTest.php:** `GET /settings/not-for-me` returns 200 with the shell.
  - **NotForMe:** it lists hidden shows by title, sorted by name with `byName`. Undo removes the row and calls `setHidden(id,false)`. An empty list says "None yet". An id missing from a loaded catalogue says "A show no longer listed". A `loadCatalogue` rejection with `OfflineError` shows "Show titles aren't available right now", and the rows read "Show #id" with Undo still working. Back goes to `/settings`.
  - **Settings:** there's a row "Not for me (N)" linking to the screen. With N = 0, its subline says "None yet".
- [ ] **Step 2: Run** `npx vitest run resources/js/app/router.test.ts resources/js/sw-routing.test.ts resources/js/app/screens/NotForMe.test.tsx resources/js/app/screens/Settings.test.tsx` and `php artisan test --filter=AppShellTest`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Add `|settings\/not-for-me` to `SHELL_ROUTE`.
  - Add `Route::get('/settings/not-for-me', AppShellController::class);`.
  - Add the branch to `App.tsx`.
  - Build the screen with the existing `lw-app-settings__row` and `__card` classes, with a Back link like ShowDetail's.
  - Each Undo is a `<button>` named "Undo Not for me for {title}".
  - The Settings row is placed after "Region and services".
- [ ] **Step 4: Run** `npm test`, `npm run typecheck` and `php artisan test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(settings): add the Not for me list with undo`

### Task 5: Marks, filters and the Hiding line

**Files:**
- Modify: `resources/js/app/results/marks.ts`, `resources/js/app/results/filter.ts`, `resources/js/app/results/labels.ts`, `resources/js/app/results/HidingLine.tsx`, `resources/js/app/screens/Home.tsx`
- Test: `marks.test.ts`, `filter.test.ts`, `labels.test.ts`, `suggest.test.ts`, `Home.test.tsx` (all in `resources/js/app/results/` or `screens/`)

**Interfaces:**
- Consumes: `listLiked`, `listHidden` (Task 2)
- Produces:
  - `Marks` gains `liked: ReadonlySet<number>` (effective) and `hidden: ReadonlySet<number>`. `NO_MARKS` gets empty sets.
  - `export const LIKED_MIN: RatingValue`: the Like face's value, found by word as `LOW_RATED_MAX` is.
  - `export function hiddenCount(c: Catalogue, a: Availability, s: Settings, marks: Marks): number` in `filter.ts`. It returns 0 when `s.ratedOnly`.
  - `hidingText(s: Settings, hidden = 0): string`
  - `HidingLine` takes a new prop `hidden: number`.
  - `export const NOT_FOR_ME_LINK = 'See shows marked Not for me'` in `labels.ts`.

- [ ] **Step 1: Write the failing tests:**
  - **marks:** `readMarks gives effective liked`. Seed: 1 unrated and liked → in. 2 rated 5 → in. 3 rated 4 → in. 4 rated 3 with a stale liked record put straight into the store → out. 5 rated 5 and hidden → out. And `hidden` equals `{5}`.
  - **filter:** `filterShows leaves out hidden shows`; `ratedShows keeps a hidden rated show`; `hiddenCount counts only hidden shows that would otherwise pass` (a hidden show off your services, or excluded by a trope, isn't counted); `hiddenCount is 0 with no region` and `0 when ratedOnly`.
  - **labels:** `hidingText with nothing on and 3 hidden` → `'3 shows you marked Not for me'`. `hidingText with one switch and 1 hidden` → `"Shows I've watched, 1 show you marked Not for me"`. `hidingText(s, 0)` is unchanged from today.
  - **suggest:** `nothingMatches never offers to undo Not for me`: when every show is hidden, the suggestions are empty or don't mention it.
  - **Review Focus 4:** in `App.test.tsx`, undo on NotForMe (Task 4) and then open Shows, and expect the show to be listed.
  - **Home:** `the Hiding panel links to /settings/not-for-me when a listed show is hidden`, with link text `NOT_FOR_ME_LINK`.
- [ ] **Step 2: Run** `npx vitest run resources/js/app/results resources/js/app/screens/Home.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - In `passesFilters`, `if (marks.hidden.has(show.id)) return false` goes first.
  - `hiddenCount` runs the same loop as `filterShows`: it counts shows that have services and pass `passesFilters` with `{ ...marks, hidden: new Set() }`, and are in `marks.hidden`.
  - `hidingText` writes "1 show" or "N shows you marked Not for me". With no switches on, that replaces "Nothing". With switches on, it goes at the end after a comma.
  - `HidingLine` puts an `<a href="/settings/not-for-me">` (navigating with `navigate({ name: 'not-for-me' })` from Task 4) inside its panel, only when `hidden > 0`. Home computes `hiddenCount` in a `useMemo` next to `results` and passes it in.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(results): leave out Not for me shows and count them in the Hiding line`

### Task 6: Show page buttons

**Files:**
- Modify: `resources/js/app/screens/ShowDetail.tsx`, `resources/js/app/results/icons.tsx` (only if an icon is missing)
- Test: `resources/js/app/screens/ShowDetail.test.tsx`

**Interfaces:**
- Consumes: `isLiked`, `setLiked`, `isHidden`, `setHidden` (Task 2), `LIKED_MIN` (Task 5)
- Produces: nothing for later tasks.

- [ ] **Step 1: Write the failing tests:**
  - `Liked it is a toggle button with aria-pressed, shown while the show is unrated`.
  - `Liked it on an unwatched show marks it watched and liked, and does not call noteFeature`: spy on the usage module and expect no `'watched'` call.
  - `after rating, Liked it is gone`.
  - `Not for me toggles and shows the line "You won't see this in suggestions or the show list." with an Undo button`, and Undo un-marks it.
  - `Not for me on a liked show clears Liked it`.
  - Review Focus 1: `two quick clicks on Liked it change the state once`.
  - Review Focus 2: `un-marking watched on a liked, unrated show drops Liked and makes no ratings request`. Expect no `fetch` to `/api/ratings*`.
  - Review Focus 3: `a hidden show opened at /show/:id renders its page with the Undo line`.
  - `neither button shows its state until the device answers`: both are disabled while the state is `null`.
- [ ] **Step 2: Run** `npx vitest run resources/js/app/screens/ShowDetail.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Read `isLiked(id)` and `isHidden(id)` in the same `Promise.all` as `isWatched` and `getRating`. Both toggles go through the existing `saving` ref. After a successful save, update the local `watched`, `liked` and `hidden` state from the rules, without re-reading. Labels: "Liked it" (`LoveIcon`) and "Not for me".
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Phone layout check.** Follow `docs/runbooks/phone-layout-check.md` at 360px on a watched, unrated show (four buttons). Every target should be at least 44px and nothing should be clipped. Record the result where the runbook says.
- [ ] **Step 6: Commit** `feat(show): add Liked it and Not for me to the show page`

### Finish

- [ ] Run `npm test`, `npm run typecheck`, `npm run build` and `php artisan test`. All green.
- [ ] Open the PR into the release branch. The description tells the four testers to **close and reopen the app once** after updating, because the database moved to v2.
