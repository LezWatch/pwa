# Shows You've Loved Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add setup step 4, "Shows you've loved". It shows Shows We Love under a search box, and each row has a thumbs-up toggle that marks the show Liked on the device. There's also a way back to the step from Settings.

**Architecture:** `TitleSearch` gains four optional props: `emptyShows` with `emptyHeading`, `reasons` and `rowLink` with `onRowClick`. The new `setup/Loved.tsx` uses them with a thumbs-up `rowAction` that calls `setLiked`, layered over `useMarks()`. Setup is renumbered from 5 steps to 6, everywhere a step number lives. Settings gets a row that opens `/setup/4` with `from: 'settings'`.

**Tech Stack:** TypeScript, React, Vitest with Testing Library and fake-indexeddb, Laravel routes and PHPUnit, service-worker routing.

**Spec:** `docs/superpowers/specs/2026-12-23-shows-youve-loved-design.md`

## Global Constraints

- **Picks are `setLiked` only.** This step never calls `setRating`, `sendRating` or `withdrawRating`.
- The heart (`LoveIcon`) means "We love this show". The Liked mark uses `ThumbsUpIcon` (already on the branch).
- The copy, exactly:
  - title: "Shows you've loved"
  - search label: "Search shows"
  - list heading: "Shows We Love"
  - hint: "Pick 3 or more for better suggestions."
  - count: `${n} liked`
  - buttons: "Skip for now", "Continue" and "Done"
  - row text: "Rated"
  - Settings row: "Shows you've loved", with the sub line "None yet" or `${n} liked`
  - offline copy after setup: "You're offline, and the show list hasn't downloaded yet. Connect to pick shows you've loved."
- The toggle's accessible name is `Liked: ${title}`. It uses `aria-pressed` and is at least 44×44px.
- Setup is 6 steps: 1 region, 2 genres, 3 tropes, 4 loved, 5 safety, 6 stars.
- **Never run `npm run build`.** It rebuilds Docker. Use `npm run build:assets`.
- **Branch:** `claude/onboarding-loved`, already cut from `origin/release/1.1.0`. PR into `release/1.1.0`, never `production`.
- Commit messages follow Commitlint and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tests: `npx vitest run <files>`; `npm run typecheck`; PHP with `vendor/bin/phpunit --filter AppShellTest` on the host.

## Review Focus

1. **A tap on the thumbs-up also counts as a row click.** The button sits inside the row, so its click bubbles up, and without a stop one tap toggles twice, leaving the state as it was. Test it in Task 1 ("a click on the action doesn't call onRowClick") and in Task 2 ("one tap on the thumbs-up likes it once").
2. **A show liked or rated before the visit.** It must show as pressed, or as "Rated", and count toward N. Task 2 tests both.
3. **The search query has text, and the starter list is hidden.** Toggles on search results must work the same way, and the count must update. Task 2 tests a like made from a search result.
4. **A show that's Not for me and on the Shows We Love list.** Liking it clears Not for me, through `setLiked`. The row shows pressed. Task 2 tests that `isHidden` is false afterwards.
5. **A narrow phone with a long title.** The toggle must never be squeezed below 44px. Covered by the CSS rule `flex: none` on `.lw-app-search__action` and by the phone layout check in Task 5.

---

### Task 1: `TitleSearch` gets an empty-query list, a no-reasons mode and a no-link mode

**Files:**
- Modify: `resources/js/app/search/TitleSearch.tsx`
- Modify: `resources/js/app/app.css` (near `.lw-app-search__link`, about line 1595)
- Test: `resources/js/app/search/TitleSearch.test.tsx`

**Interfaces:**
- Produces: new optional props on `TitleSearchProps`:
  ```ts
  emptyShows?: Show[];      // rows while the query is empty, in the given order
  emptyHeading?: string;    // an <h2> above them
  reasons?: boolean;        // default true; false: no reason line, no streaming note
  rowLink?: boolean;        // default true; false: row text in a <div class="lw-app-search__link lw-app-search__text">, no <a>
  onRowClick?(show: Show): void; // with rowLink false: a click on the row outside .lw-app-search__action
  ```
  The `onPick` prop stays required. Callers using `rowLink={false}` pass a no-op.

- [ ] **Step 1: Write the failing tests** in `TitleSearch.test.tsx`, using the `show`/`catalogue` helpers from `test-helpers.ts`:
  - `it('with emptyShows and no query, shows the heading and those rows in order')`: pass `emptyShows=[b, a]` and `emptyHeading="Shows We Love"`. Expect `getByRole('heading', { level: 2, name: 'Shows We Love' })`, and row titles in order `[b.title, a.title]`. The hint "Search titles, tropes, genres and networks." is still there.
  - `it('typing replaces the empty list with results, and clearing brings it back')`: use a controlled wrapper with `useState`. Expect the heading to be gone while typing and back after clearing.
  - `it('an empty emptyShows shows only the hint')`: no heading.
  - `it('pages the empty list by 40 with Show more')`: 45 shows, so 40 rows, then 45 after a click.
  - `it('draws rowAction on empty-list rows')`.
  - `it('reasons false drops the reason line and the streaming note')`: set up a show marked Not for me (marks with `hidden` containing it) and `availability={null}`. Expect no "Marked Not for me", and no "Streaming details aren't available" text.
  - `it('rowLink false draws no link, and a row click calls onRowClick')`: expect `queryAllByRole('link')` to have length 0. Clicking the title text calls `onRowClick` with the show, and `onPick` isn't called.
  - `it('a click on the action does not call onRowClick')`: `rowAction` renders `<button>x</button>`. Clicking it leaves `onRowClick` uncalled.

- [ ] **Step 2: Run** `npx vitest run resources/js/app/search/TitleSearch.test.tsx`. Expected: the new tests fail.

- [ ] **Step 3: Implement.**
  - The rows to draw are `empty ? (emptyShows ?? []).map(show => ({ show })) : hits`, so the same `.slice(0, shown)` and Show more code serves both. The `shown` count already resets when the query changes.
  - Pull the row body (title, check, years, line 3) into a local function, so it can be used inside `<a>` or inside `<div>`.
  - `reasons === false`: `reason` is `null` and `note` is `null`.
  - The row's `onClick` (only when `rowLink === false`) returns early when `(e.target as Element).closest('.lw-app-search__action')`, then calls `onRowClick?.(show)`. The `<div>` gets no role and no tabIndex.
  - CSS: add `cursor: pointer` for `.lw-app-search__text`. The flex column layout comes from also having the `lw-app-search__link` class.

- [ ] **Step 4: Run** the same file, plus `resources/js/app/screens/Search.test.tsx`. Expected: all pass, and Search is unchanged.

- [ ] **Step 5: Commit**: `feat(search): let TitleSearch show a list before typing, and rows without links`.

### Task 2: The Loved step

**Files:**
- Create: `resources/js/app/setup/Loved.tsx`
- Create: `resources/js/app/setup/Loved.test.tsx`
- Modify: `resources/js/app/app.css` (a toggle style next to `.lw-app-pref`)

**Interfaces:**
- Consumes: the Task 1 props; `setLiked(id, liked): Promise<void>`, `getSettings`, `isLiked`, `isWatched`, `isHidden`, `setHidden` and `setRating` from `../../store`; `useMarks(): Marks | null` and `Marks`; `byName` from `../results/filter`; `ThumbsUpIcon`; `SetupLayout`; `loadCatalogue` and `OfflineError`; `useReport`; `navigate`.
- Produces: `export function Loved({ setupComplete }: { setupComplete: boolean })`. During setup, Continue and Skip go to `navigate({ name: 'setup', step: 5 })`. After setup, Done calls `navigate({ name: 'settings' }, { replace: true })`. The `step` passed to `SetupLayout` is `4`. Until Task 3 widens `SetupStep`, the value 4 already type-checks.

- [ ] **Step 1: Write the failing tests** in `Loved.test.tsx`. Mock `../data` the way `Tropes.test.tsx` does, with a catalogue built from `test-helpers`: three `we_love` shows ("Carmilla", "Feel Good", "Gentleman Jack") and one non-We-Love show ("Zed"). Use the real store with fake-indexeddb, resetting it with `__resetForTests` as other store-backed tests do. Wrap `setRating`/`sendRating` in `vi.fn` spies, as `ShowDetail.test.tsx` does.
  - `lists Shows We Love A to Z, under the heading, and not other shows`
  - `one tap on the thumbs-up likes it once, marks it watched, and a second tap unlikes it but leaves it watched`: check `aria-pressed` `'true'` and then `'false'`, and `isLiked`/`isWatched`.
  - `a tap on the row title toggles it too`
  - `never rates`: after toggling, `setRating` and `sendRating` haven't been called.
  - `a show rated before shows "Rated" and no toggle`: call `setRating(id, 5)` first. Expect no button named `Liked: Carmilla`, and the row has "Rated".
  - `a show liked before shows pressed and counts`: call `setLiked(id, true)` first. Expect "1 liked".
  - `liking a Not for me show clears Not for me`: `setHidden(id, true)` first; after the tap, `isHidden` is false.
  - `a like from a search result counts`: type "zed", tap `Liked: Zed`, and expect "1 liked".
  - `two quick clicks change the state once`: two `fireEvent.click` calls, and `setLiked` is called once.
  - `a failed write puts the toggle back and reports`: make `setLiked` reject once. `aria-pressed` returns to `'false'`, and the report function wired through `ReportContext` is called.
  - `count, hint and button`: 0 picks shows the hint, no "liked" line, and "Skip for now". 2 picks show "2 liked", the hint and "Continue". 3 picks show "3 liked" and no hint.
  - `Continue and Skip go to /setup/5`
  - `after setup: no progress bar, Done goes to Settings, replacing the entry`: `setupComplete` is true. There's no "Step 4 of", and after Done, `location.pathname` is `/settings` and `history.length` hasn't grown.
  - `offline: the setup alert, and after setup its own wording`

- [ ] **Step 2: Run** `npx vitest run resources/js/app/setup/Loved.test.tsx`. Expected: FAIL, because the module isn't found.

- [ ] **Step 3: Implement `Loved`.**
  - State: `catalogue`, `offline`, `query`, `overrides: Map<number, boolean>`, and `pending: Set<number>` (a ref, so two quick clicks see it at once).
  - `liked(id) = overrides.get(id) ?? marks.liked.has(id)`.
  - The count is over `marks.liked`, with overrides applied and only for unrated ids.
  - The marks passed to `TitleSearch`: `watched` plus the ids overridden to true, so the check follows a like made now.
  - `toggle(show)`: do nothing while `marks` is null, if the show is rated, or if its id is pending. Otherwise flip the override, add the id to `pending`, call `setLiked`, and in `finally` remove it. On error, restore the previous value and call `report(e)`.
  - `emptyShows`: `catalogue.shows.filter(s => s.we_love)`, sorted by `byName.compare(a.title, b.title) || a.id - b.id`, and memoized.
  - `rowAction(show)`: `null` while `marks` is null. For a rated show, `<span className="lw-app-loved__rated">Rated</span>`. Otherwise a `<button type="button" className="lw-app-loved__toggle" aria-pressed aria-label={`Liked: ${show.title}`}>` holding `<ThumbsUpIcon />`.
  - Pass `reasons={false}`, `rowLink={false}`, `onRowClick={toggle}`, `onPick={() => {}}`, `availability={null}`, and `settings` from `getSettings()`.
  - Footer: a fragment with the count line (when N > 0) and the hint line (when N < 3). The intro wording is the builder's call.
  - CSS: `.lw-app-loved__toggle` is 2.75rem square and uses the `.lw-app-pref` border and pressed colors. `.lw-app-loved__rated` uses the muted ink color and `font-size: 0.875rem`.

- [ ] **Step 4: Run** the test file and `npm run typecheck`. Expected: all pass.

- [ ] **Step 5: Commit**: `feat(setup): add the Shows you've loved step`.

### Task 3: Setup becomes 6 steps, with Loved at step 4

**Files:**
- Modify: `resources/js/app/router.ts:4-5,28`
- Modify: `resources/js/app/ui/Progress.tsx`
- Modify: `resources/js/app/screens/Setup.tsx`
- Modify: `resources/js/app/setup/Safety.tsx`
- Modify: `resources/js/app/setup/Stars.tsx`
- Modify: `resources/js/sw-routing.js:6`
- Modify: `routes/web.php:8`
- Tests: `router.test.ts`, `ui/ui.test.tsx`, `screens/Setup.test.tsx`, `App.test.tsx`, `setup/{Region,Genres,Tropes,Safety,Stars}.test.tsx`, `sw-routing.test.ts`, `tests/Feature/AppShellTest.php`

**Interfaces:**
- Consumes: `Loved` from Task 2.
- Produces: `SetupStep = 1 | 2 | 3 | 4 | 5 | 6`.

- [ ] **Step 1: Update the tests first.**
  - "of 5" becomes "of 6" in every test listed above.
  - Safety's tests: its path becomes `/setup/5`, it's "Step 5 of 6", and it goes to `/setup/6`.
  - Stars' tests: its path becomes `/setup/6`, and it's "Step 6 of 6".
  - Tropes still goes to `/setup/4`.
  - `router.test.ts`: `parseRoute('/setup/6')` returns step 6, and `/setup/7` returns `null`. The `resolveRoute` cases use step 6.
  - `Setup.test.tsx`: mock `../setup/Loved`, and its `it.each` becomes `[4,'Loved'],[5,'Safety'],[6,'Stars']`.
  - `App.test.tsx`: lines 211 and 225 move to the new numbers, so `/setup/6` is Stars.
  - `sw-routing.test.ts`: steps `'1'`…`'6'` are shell, and `/setup/7` is network.
  - `AppShellTest`: add `'step 6' => ['/setup/6']`. If there's a not-found provider, `/setup/7` goes there.

- [ ] **Step 2: Run** `npx vitest run resources/js` and `vendor/bin/phpunit --filter AppShellTest`. Expected: the renumbered tests fail.

- [ ] **Step 3: Implement.**
  - `SetupStep` and the comment "region, genres, tropes, loved, safety, stars".
  - The pattern becomes `[1-6]`, and `STEPS = 6`.
  - `Setup.tsx`: `step === 4` renders `<Loved setupComplete={settings.setupComplete} />`, 5 renders Safety, and the default is Stars.
  - Safety uses `step={5}` in its layout and navigates to 6. Stars uses `step: 6 as const`.
  - `SHELL_ROUTE` uses `setup\/[1-6]`, and `whereIn` lists `'1'` to `'6'`.

- [ ] **Step 4: Run** all of `npx vitest run`, `npm run typecheck` and `vendor/bin/phpunit`. Expected: all pass.

- [ ] **Step 5: Commit**: `feat(setup): make Shows you've loved step 4 of 6`.

### Task 4: The Settings row

**Files:**
- Modify: `resources/js/app/screens/Settings.tsx` (between the Region row and the Not for me row)
- Test: `resources/js/app/screens/Settings.test.tsx`

**Interfaces:**
- Consumes: `readMarks()` from `../results/marks` and `ThumbsUpIcon`.

- [ ] **Step 1: Write the failing tests.**
  - `it('has Shows you\'ve loved after Region, with None yet, and opens step 4 from Settings')`: the link `/setup/4`. Clicking it gives `location.pathname` `/setup/4` and `history.state.from` `'settings'`.
  - `it('counts liked shows on the Shows you\'ve loved row')`: call `setLiked` twice first, and expect "2 liked".

- [ ] **Step 2: Run** `npx vitest run resources/js/app/screens/Settings.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - On mount, the count is `readMarks().then(m => m.liked.size)`. It's `null` until read, and then there's no sub line.
  - The row is built like the Region row: `href="/setup/4"`, and the click calls `navigate({ name: 'setup', step: 4 }, { state: { from: 'settings' } })`.

- [ ] **Step 4: Run** the file. Expected: PASS.

- [ ] **Step 5: Commit**: `feat(settings): open Shows you've loved from Settings`.

### Task 5: Check it on a phone, and open the PR

- [ ] **Step 1:** `npx vitest run`, `npm run typecheck`, `vendor/bin/phpunit` and `npm run build:assets`. All of them must pass.
- [ ] **Step 2:** Follow `docs/runbooks/phone-layout-check.md` at 360px. Check `/setup/4` with a long title, a pressed and an unpressed toggle, a "Rated" row, the footer with its hint, and the keyboard up. Check the Settings row. Fix any overflow, and commit it as `fix(setup): …`.
- [ ] **Step 3:** Push, then open the PR into `release/1.1.0` with the title `feat(setup): add the Shows you've loved step`.
