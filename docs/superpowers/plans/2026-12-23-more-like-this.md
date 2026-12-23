# Similarity and "More Like This" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An on-device ranking of shows against a set of seed shows (hand-picked first, then tags), and a "More like this" section of up to 6 rows on the show page.

**Architecture:** A pure module, `app/similar/rank.ts`, prepares each catalogue once (reverse `similar` map, memoized in a `WeakMap`) and ranks candidates against any seed set, with an `eligible` callback for the caller's rules. `app/similar/MoreLikeThis.tsx` draws the rows in the search row style. `ShowDetail` renders it, saves and restores its place in its own history entry, and opens suggested shows with `SHOW_FROM_SIMILAR`.

**Tech Stack:** TypeScript, React, Vitest with Testing Library and fake-indexeddb.

**Spec:** `docs/superpowers/specs/2026-12-23-more-like-this-design.md`

## Global Constraints

- Nothing leaves the phone. No network call, no new usage flag, no change to `store/usage.ts` or `docs/privacy/usage.md`.
- Not for me shows never appear (`passesFilters` already returns false for them).
- The heart (`LoveIcon`) is "We love this show" only. This piece uses no Liked icon.
- Copy, exactly:
  - heading: "More like this"
  - picked reason: "Picked by LWTV"
  - other-service line: `REASON_TEXT.services` ("Not on your services")
  - back link name: `Back to ${title}`
- At most 6 rows. No "Show more".
- Rows are at least 44px tall. The whole row is one link.
- **Never run `npm run build`.** It rebuilds Docker. Use `npm run build:assets`.
- **Branch:** `claude/more-like-this`, cut from `origin/release/1.1.0`. PR into `release/1.1.0`, never `production`.
- Commits follow Commitlint and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Back into a show whose suggested row is gone** (B marked Not for me, then Back): the scroll is restored, focus lands on the heading, nothing throws. Pinned in Task 4.
2. **The middle page of a chain** (A → B → C, Back to B): B restores its place and doesn't jump to the top first. Pinned in Task 4.
3. **A show whose `similar` names itself or an id not in the catalogue** (the contract drops these, but a cached old catalogue may not): never a hit for itself, no crash. Pinned in Task 1.
4. **A seed that is also eligible-blocked** (the page's own show marked Not for me): it's still a seed, its section still shows. Pinned in Task 1 (`eligible` applies only to candidates).
5. **Opening a row with a modifier key** (a new tab): no place saved, no navigation. Pinned in Task 3.

---

### Task 1: The ranking

**Files:**
- Create: `resources/js/app/similar/rank.ts`
- Test: `resources/js/app/similar/rank.test.ts` (build shows with `show()` and `catalogue()` from `../search/test-helpers`; extend `catalogue()`'s `terms` argument with `formats` and `countries` if a test needs them)

**Interfaces:**
- Produces:
  ```ts
  export interface SimilarHit { show: Show; picked: boolean; score: number; shared: string[]; because: number }
  export interface PreparedSimilar { /* opaque */ }
  export function prepareSimilar(c: Catalogue): PreparedSimilar;
  export function rankSimilar(
      p: PreparedSimilar,
      seeds: Iterable<number>,
      opts?: { eligible?: (show: Show) => boolean; year?: number },
  ): SimilarHit[];
  export const WEIGHTS: { genre: number; trope: number; era: number; network: number; format: number; country: number };
  ```
  `year` is "this year" for on-air ranges, and defaults to `new Date().getFullYear()`.

- [ ] **Step 1: Write the failing tests** in `rank.test.ts`:
  - `picks count both ways`: seed A with `similar: [B]`, and C with `similar: [A]` → B and C are `picked: true`.
  - `a pick ranks above any tag-only hit`: D shares two genres and a trope with A but isn't picked, and B shares nothing → order `[B, D]`. B's `shared` is `[]`.
  - `a genre outweighs a trope`: X shares one genre, Y shares one trope (same years) → X before Y.
  - `era outweighs network`: two candidates sharing the same genre; one with overlapping years, the other sharing a station 20 years apart → the era one first.
  - `era fades with distance`: overlapping > 3 years apart > 15 years apart (all with the same one genre). On-air `year_end: null` counts up to `year` (pass `year: 2026`). A show not on air with no `year_end` is the single year `year_start`.
  - `era, network, format or country alone is not a hit`: a candidate sharing all four but no genre or trope → not in the result.
  - `several seeds add up`: Z shares a genre with seeds S1 and S2, W shares the same genre with S1 only → Z before W. Seeds never appear as hits.
  - `because names the seed that scored highest`, with a picked seed winning over a higher-scoring tag-only one, and ties going to the lower id.
  - `eligible filters candidates, not seeds`: `eligible: (s) => s.id !== B.id` drops B. A seed that `eligible` rejects still seeds.
  - `shared names`: most-shared across seeds first, genres before tropes on a tie, then by name. At most 2. Ids missing from the dictionary are skipped.
  - `ties fall to lwtv_score (null last), then name, then id`.
  - `unknown seeds and self-picks are ignored`: `rankSimilar(p, [999])` → `[]`. `rankSimilar(p, [])` → `[]`. A show whose `similar` lists itself or 999 doesn't throw and isn't its own hit.
  - `prepareSimilar is memoized per catalogue`: the same object for the same catalogue, and a different one for a `structuredClone`.

- [ ] **Step 2: Run them and see them fail**

  Run: `npx vitest run resources/js/app/similar/rank.test.ts`
  Expected: FAIL, cannot resolve `./rank`.

- [ ] **Step 3: Implement `rank.ts`**

  Weights (named in `WEIGHTS`, one place): genre 3, trope 2, era up to 1.5, network 1, format 0.5, country 0.5. Each shared genre, trope, network, format or country adds its weight. Era is per seed–candidate pair:

  ```
  end(s)  = s.year_end ?? (s.on_air ? year : s.year_start)
  gap     = max(0, b.start - a.end, a.start - b.end)       // 0 when ranges overlap
  era     = gap >= 10 ? 0 : WEIGHTS.era * (1 - gap / 10)    // no year_start on either: 0
  ```

  The tag score against one seed is 0 unless at least one genre or trope is shared. `score` is the sum over seeds, and a candidate is a hit when picked or `score > 0`. Sort: `picked` first, then `score` descending, then `lwtv_score` descending (null last), then `byName.compare(title)`, then id. `shared` counts each term name across seeds.

- [ ] **Step 4: Run the tests and see them pass**

  Run: `npx vitest run resources/js/app/similar/rank.test.ts && npm run typecheck`
  Expected: PASS, no type errors.

- [ ] **Step 5: Commit**: `feat(similar): rank shows against a set of seeds on the device`

### Task 2: Back from a suggested show

**Files:**
- Modify: `resources/js/app/router.ts` (beside `SHOW_FROM_SEARCH` and `backFromShow`)
- Test: `resources/js/app/router.test.ts`

**Interfaces:**
- Produces: `export const SHOW_FROM_SIMILAR = { from: 'similar' } as const;` The show page opens with the state `{ ...SHOW_FROM_SIMILAR, title: string }`. `backFromShow()` calls `history.back()` for `from` of `'list'`, `'search'` or `'similar'`.

- [ ] **Step 1: Extend the test** `backFromShow goes back when the list or search opened the show…` with `{ ...SHOW_FROM_SIMILAR, title: 'X' }` (three back calls), and rename it to name "a suggested show".
- [ ] **Step 2: Run it and see it fail.** `npx vitest run resources/js/app/router.test.ts` → FAIL (import or call count).
- [ ] **Step 3: Add `SHOW_FROM_SIMILAR`, and the case in `backFromShow`.**
- [ ] **Step 4: Run it and see it pass.** Same command → PASS.
- [ ] **Step 5: Commit**: `feat(router): back from a show opened from More like this`

### Task 3: The section component

**Files:**
- Create: `resources/js/app/similar/MoreLikeThis.tsx`
- Modify: the app stylesheet that holds `.lw-app-search__row` (find it with `grep -rn "lw-app-search__row" resources/`), for `.lw-app-similar` spacing and its heading only
- Test: `resources/js/app/similar/MoreLikeThis.test.tsx`

**Interfaces:**
- Consumes: `prepareSimilar` and `rankSimilar` (Task 1); `passesFilters`, `showServices` (`results/filter`); `streamingNote`, `REASON_TEXT` (`search/hidden`); `yearsText` (`search/TitleSearch`); `showMark` (`results/marks`); `routePath` (`router`).
- Produces:
  ```tsx
  export const MORE_LIKE_THIS = 6;
  export function MoreLikeThis(props: {
      showId: number;
      catalogue: Catalogue;
      availability: Availability | null;
      settings: Settings;
      marks: Marks;              // already read: the caller draws nothing until it is
      onOpen(show: Show): void;  // a plain click on a row
      headingRef?: Ref<HTMLHeadingElement>;
  }): JSX.Element | null;
  ```
  It renders `<section className="lw-app-similar" aria-labelledby={id}>`, then `<h2 id={id} tabIndex={-1} ref={headingRef}>More like this</h2>`, then a `<ul className="lw-app-search__list">` of `<li className="lw-app-search__row">` rows, each with `<a className="lw-app-search__link" href="/show/:id" data-show-id>`. It returns `null` with no rows. Rank with `eligible = (s) => passesFilters(s, settings, catalogue, marks)`, memoized on `[catalogue, showId, settings, marks]`.

- [ ] **Step 1: Write the failing tests**, on the fixture catalogue (`tests/Fixtures/app/catalogue.json`; 90001 The Lantern Years and 90002 Diamond Girls pick each other) or built shows:
  - `lists picked shows first with "Picked by LWTV"`: for 90001, the first row is Diamond Girls, and its line is `${yearsText(show)} · Picked by LWTV`.
  - `a tag-only row names what it shares`: Cross Fade (90009) shares Drama and Period drama with 90001, and its line ends `· Drama, Period drama`.
  - `at most 6 rows`: a built catalogue with 10 candidates → 6 `listitem`s.
  - `leaves out Not for me and filtered shows`: `marks.hidden` has 90002 → no Diamond Girls. `settings.triggers: 'hide-high'` → no Northbound (90007, high).
  - `ignores "Only shows I've rated"`: `ratedOnly: true` with nothing rated still lists rows.
  - `says when a show isn't on the person's services`: settings `services: []`, region `US` → each row has "Not on your services". With `region: null` → no such line.
  - `draws nothing with no rows`: a catalogue whose show shares nothing → `container` is empty.
  - `a plain click calls onOpen; a modified one doesn't`: `fireEvent.click(link, { metaKey: true })` → `onOpen` not called and the default not prevented.
  - `the watched check`: `marks.watched` has 90002 → its row has the `Watched` label.

- [ ] **Step 2: Run them and see them fail.** `npx vitest run resources/js/app/similar/MoreLikeThis.test.tsx` → FAIL.
- [ ] **Step 3: Implement `MoreLikeThis.tsx` and its CSS.** The reason line joins `yearsText(show)` and the reason with ` · `, or is the reason alone with no years. The services line shows only when `streamingNote(availability, settings) === null` and `showServices(show, availability, settings)` is empty, with the classes `lw-app-search__line lw-app-search__reason`.
- [ ] **Step 4: Run them and see them pass.** Same command, plus `npm run typecheck` → PASS.
- [ ] **Step 5: Commit**: `feat(similar): More like this rows`

### Task 4: The show page

**Files:**
- Modify: `resources/js/app/screens/ShowDetail.tsx`
- Test: `resources/js/app/screens/ShowDetail.test.tsx`

**Interfaces:**
- Consumes: `MoreLikeThis` (Task 3); `SHOW_FROM_SIMILAR`, `backFromShow`, `navigate` (Task 2); `useMarks` (`results/marks`).
- Produces: the history-entry shape `{ ...existing, similar: { scrollY: number; showId: number } }`, saved on the page's own entry before it opens a suggestion.

Changes:
- Keep the loaded `catalogue` and `availability` in state beside `state` (the `found` branch). Read `useMarks()`. Draw `<MoreLikeThis>` after the actions block and before `ShowLink`, only once `state.kind === 'found'` and marks are non-null.
- `onOpen(show)`: `history.replaceState({ ...history.state, similar: { scrollY: window.scrollY, showId: show.id } }, '', location.pathname)`, then `navigate({ name: 'show', id: show.id }, { state: { ...SHOW_FROM_SIMILAR, title } })`.
- On mount, read the entry once: `from`, `title` and `similar`. When `from === 'similar'` and there's no `similar` place, `window.scrollTo(0, 0)`.
- A `useLayoutEffect` gated on found data and marks: if a `similar` place was read, focus `[data-show-id="${showId}"]` inside the section, or the heading (via `headingRef`), or `<main>` (give it `tabIndex={-1}`) when there's no section. Use `{ preventScroll: true }`, then `window.scrollTo(0, scrollY)`, then drop `similar` from the entry with `replaceState`. Run it once.
- The back link's name: `Back to ${title}` when `from === 'similar'` and `title` is a string; else as today.

- [ ] **Step 1: Write the failing tests:**
  - `shows More like this after the actions`: for 90001, a `region` named "More like this", with Diamond Girls first. It comes before the LezWatch.TV link in document order.
  - `draws no section until marks are read`: hold `listWatched` (mock it to a pending promise) → no "More like this" heading while the page's title is there.
  - `opening a suggestion saves the place and opens the show`: click Diamond Girls → `history.state` has `{ from: 'similar', title: 'The Lantern Years' }`, location is `/show/90002`, and the previous entry (spy `replaceState`) got `similar: { showId: 90002, scrollY }`.
  - `a suggested show opens at the top`: entry `{ from: 'similar', title: 'The Lantern Years' }` with no place → `scrollTo(0, 0)` called.
  - `its back link names the show it came from, and goes back`: link name "Back to The Lantern Years"; clicking it calls `history.back`.
  - `coming back restores the place and focuses the row`: entry `{ ...SHOW_FROM_LIST, similar: { scrollY: 640, showId: 90002 } }` → `scrollTo(0, 640)`, focus on the Diamond Girls link, `history.state.similar` gone, `from` kept.
  - `coming back with the row gone focuses the heading`: same entry, with 90002 marked Not for me in the store → `scrollTo(0, 640)`, focus on the "More like this" heading.
  - `the middle of a chain restores rather than jumping`: entry `{ from: 'similar', title: 'X', similar: { scrollY: 300, showId: 90002 } }` → `scrollTo(0, 0)` **not** called; `scrollTo(0, 300)` called.

- [ ] **Step 2: Run them and see them fail.** `npx vitest run resources/js/app/screens/ShowDetail.test.tsx` → the new tests FAIL, and the old ones still pass.
- [ ] **Step 3: Implement the changes above.**
- [ ] **Step 4: Run the whole suite.** `npx vitest run && npm run typecheck` → PASS.
- [ ] **Step 5: Commit**: `feat(show): More like this on the show page`

### Task 5: Phone check and the PR

**Files:**
- Modify: `docs/runbooks/phone-layout-check.md` (a new section after "1.1.0: Liked it and Not for me")

- [ ] **Step 1: Add the section** "1.1.0: More like this", checked at 360 wide as well as 390:
  - Open The Lantern Years. "More like this" is below the buttons and above the LezWatch.TV link, and Diamond Girls is first with "Picked by LWTV".
  - The rows wrap long titles without scrolling sideways, and each row is at least 44px tall.
  - With services narrowed so a row isn't on them, that row reads "Not on your services".
  - Tap a row: the new show opens at the top, and its back link goes back to The Lantern Years at the same place, with the row focused.
  - Mark a suggested show Not for me, go Back: it's gone from the section, and the page is where it was.
- [ ] **Step 2: Run the check** with `npm run preview:fixtures` at 360×800 in the built-in browser, and tick the boxes. Fix anything that fails, in the task that owns it.
- [ ] **Step 3: Build the assets.** `npm run build:assets` → succeeds.
- [ ] **Step 4: Commit**: `docs(runbook): phone check for More like this`
- [ ] **Step 5: Push and open the PR** into `release/1.1.0`, then bind it with the ccd_pr tools.
