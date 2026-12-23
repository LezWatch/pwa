# Title Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Search screen at `/search` that finds any show in the on-device catalogue by title or by trope, genre or network name. Each result says why the Shows list leaves it out, if it does. The screen is built on a reusable `TitleSearch` component, which onboarding will reuse.

**Architecture:** There are two pure modules in `app/search/`. `match.ts` normalizes once per catalogue, then ranks hits in five tiers. `hidden.ts` mirrors `filterShows` branch for branch to give a left-out reason. `TitleSearch.tsx` is a controlled component (query in, `onQuery`/`onPick` out) with no route or history of its own. `screens/Search.tsx` owns data loading, the query's history entry and Back. Home gets a search button and keeps its place without a show to focus.

**Tech Stack:** TypeScript, React, Vitest with Testing Library, Laravel routes and PHPUnit, service-worker routing.

**Spec:** `docs/superpowers/specs/2026-12-23-title-search-design.md`

## Global Constraints

- **The query never leaves the phone.** The only thing sent is the usage flag `search`, which means "searched at least once this week".
- No new npm or Composer dependency.
- Middle-of-word matches count only for typed words of **3 or more** characters.
- Tiers: 0 = title starts with the whole query; 1 = title, every word a start match; 2 = title, at least one middle match; 3 = term, every word a start match; 4 = term, at least one middle match. Within a tier: `byName.compare(title)`, then `id`.
- The term kinds searched are tropes, genres and networks (`stations`), checked in that order. Their labels are `Trope:`, `Genre:` and `Network:`.
- The reason copy, exactly: "Marked Not for me", "Not on your services", "Hidden by your filters", "Not rated: your list shows only rated shows".
- Note copy, exactly: "Choose your country to see which shows you can stream." (linking to `/setup/1`), and "Streaming details aren't available right now, so this can't say what's on your services."
- Hint copy: "Search titles, tropes, genres and networks." No-match copy: `No shows match “${query}”.`
- Pages of 40, with "Show more", as Home's `PAGE`.
- Touch targets are 44px or more. The input's text is at least 16px.
- **Never run `npm run build`.** It rebuilds Docker. Use `npm run build:assets`.
- **Branch:** `claude/title-search`, already cut from `release/1.1.0`. PR into `release/1.1.0`, never `production`.
- Commit messages follow Commitlint and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Typing fast, then deleting back to empty.** This should show the hint again, reset to 40 rows and not call `noteFeature` a second time (Task 3 test).
2. **A catalogue update while the Search screen is open** (`onDataUpdated`). The results should follow the new catalogue: the prepared index is memoized on the catalogue object, not built once (Task 4 test).
3. **Reloading `/search` with a query saved in history.** The box and results should come back, Back should go home rather than leave the app, and the keyboard shouldn't pop up (Task 4 test).
4. **A query made only of punctuation or spaces** (`"  - '"`). This should act as empty, with the hint, no "No shows match" and no usage flag (Tasks 1 and 3 tests).
5. **Opening a show from search with a modified click** (Cmd or Ctrl). The browser should open its own tab, and `onPick` should not be called (Task 3 test).

---

### Task 1: The matcher

**Files:**
- Create: `resources/js/app/search/match.ts`
- Test: `resources/js/app/search/match.test.ts`

**Interfaces:**
- Produces:
  - `normalize(s: string): string[]`, the query form: words with inside-word `'`, `’`, `-` and `.` joined, with nothing extra kept.
  - `type TermKind = 'trope' | 'genre' | 'network'`
  - `interface SearchHit { show: Show; tier: 0 | 1 | 2 | 3 | 4; term?: { kind: TermKind; name: string } }`
  - `interface PreparedSearch`, which is opaque
  - `prepareSearch(c: Catalogue): PreparedSearch`
  - `searchShows(p: PreparedSearch, query: string): SearchHit[]`
  - `TERM_LABEL: Record<TermKind, string>`, which is `{ trope: 'Trope', genre: 'Genre', network: 'Network' }`

- [ ] **Step 1: Write the failing tests.** Build a small catalogue in the test with a `show(id, title, { tropes, genres, stations })` helper. Base it on `withShowDefaults` from `app/data.ts`, or on a literal with every `Show` field. Terms: trope 1 "Vampires", genre 2 "Comedy", station 3 "HBO", trope 4 "Martial arts".
  - `normalize`: `normalize("Amélie")` is `['amelie']`; `normalize("Don't Stop")` is `['dont','stop']`; `normalize("The X-Files")` is `['the','xfiles']`; `normalize("Carmilla: The Movie")` is `['carmilla','the','movie']`; `normalize("  - ' ")` is `[]`.
  - `accents and case are ignored`: "AMELIE" finds "Amélie".
  - `inside-word punctuation joins, and its parts are also words in titles`: "dont" finds "Don't Stop". "xfiles", "x files" and "files" each find "The X-Files".
  - `words match in any order`: "word l" finds "The L Word".
  - `middle matches need 3 characters`: "girl" finds "Supergirl" at tier 2; "gi" doesn't find "Supergirl".
  - `tiers and their order`: with titles "Girls Club" (0 for "girl"), "Gossip Girl" (1), "Supergirl" (2), a show untitled for "girl" with trope "Girl power" (3), and one with genre "Cowgirl western" (4), `searchShows(p,'girl').map(h=>h.tier)` is `[0,1,2,3,4]`.
  - `alphabetical inside a tier, then id`: "girl b" and "Girl A" are both tier 0 for "girl", and come out "Girl A", then "girl b". Two shows with the same title come out by id.
  - `query words can't split across title and a term`: a show titled "Carmilla" with trope "Vampires" doesn't match "carmilla vampires".
  - `the matched term is the first by kind, then by the show's id order`: add trope 5 "Hidden identity" and trope 6 "Hospital". A show titled "Zed" with tropes `[6, 5]` and stations `[3]` gives `term` `{ kind: 'trope', name: 'Hospital' }` for the query "h". Unknown term ids in `show.tropes` (for example 999) are skipped with no throw.
  - `title hits carry no term`: `hit.term` is `undefined` for tiers 0 to 2.
  - `empty and punctuation-only queries return []`.
- [ ] **Step 2: Run** `npx vitest run resources/js/app/search/match.test.ts`. Expected: FAIL (there's no module).
- [ ] **Step 3: Implement.** For each show, `prepareSearch` stores the joined normalized title, its word list with the split parts added, and, per kind, the matching term entries in id-list order (`{ kind, name, words }`). Normalize each term name once per catalogue in a `Map` keyed by kind and id. A string's match result is `'start' | 'middle' | null`: `null` if any query word matches no word; `'middle'` if any query word needed a middle match. Tier 0 is `joinedTitle.startsWith(queryWords.join(' '))`.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then run `npm run typecheck`.
- [ ] **Step 5: Commit** `feat(search): match titles and term names on the device`

### Task 2: Why a result is left out

**Files:**
- Create: `resources/js/app/search/hidden.ts`
- Test: `resources/js/app/search/hidden.test.ts`

**Interfaces:**
- Consumes: `passesFilters`, `showServices`, `regionKnown` from `results/filter.ts`; `Marks` from `results/marks.ts`
- Produces:
  - `type HiddenReason = 'not-for-me' | 'services' | 'filters' | 'not-rated'`
  - `hiddenReason(show: Show, c: Catalogue, a: Availability | null, s: Settings, marks: Marks): HiddenReason | null`
  - `REASON_TEXT: Record<HiddenReason, string>`, with the four strings from Global Constraints
  - `type StreamingNote = 'no-region' | 'no-availability'`
  - `streamingNote(a: Availability | null, s: Settings): StreamingNote | null`. With `a === null` it's `'no-availability'`, with `!regionKnown(a, s)` it's `'no-region'`, and otherwise `null`.

- [ ] **Step 1: Write the failing tests.** Use the fixtures `tests/Fixtures/app/catalogue.json` and `availability.json`, the way `filter.test.ts` loads them, with `defaultSettings()` plus a region and services.
  - `each reason`: hidden → `'not-for-me'`; a show with no offers in the region → `'services'`; an excluded trope → `'filters'`.
  - `priority`: a Not-for-me show that's also off services and filtered is `'not-for-me'`. Off services and filtered is `'services'`.
  - `null exactly for the shows filterShows returns`: for every show in the fixture, `hiddenReason(...) === null` equals `filterShows(...).some(r => r.show.id === show.id)`. Run it with `ratedOnly: false` and with `ratedOnly: true`, using marks that rate one hidden show and one off-services show.
  - `ratedOnly: an unrated show is 'not-rated' and a rated Not-for-me show is null`.
  - `no region or no availability skips the services step`: with `region: null`, or with `a = null`, an off-services show gives `null`, and a filtered one gives `'filters'`.
  - `streamingNote`: the three cases.
- [ ] **Step 2: Run** `npx vitest run resources/js/app/search/hidden.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** to the spec's order ("Why a result is left out"). The services step runs only when `a !== null && regionKnown(a, s)`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): say why the list leaves a result out`

### Task 3: The `search` usage flag and the `TitleSearch` component

**Files:**
- Modify: `docs/privacy/usage.md` (the `features` row, and the "never what was chosen" sentence gains "searches"). **Commit this first, on its own.**
- Modify: `resources/js/store/usage.ts` (`FEATURES` gains `'search'` at the end), `app/Usage/UsageInput.php` (the same)
- Modify: `resources/js/store/usage.test.ts`, `tests/Feature/UsageEndpointsTest.php`, `tests/Feature/AdminUsageTest.php`, wherever they list the features
- Create: `resources/js/app/search/TitleSearch.tsx`, and CSS in `resources/js/app/app.css` under `.lw-app-search…`
- Test: `resources/js/app/search/TitleSearch.test.tsx`

**Interfaces:**
- Consumes: Task 1 and Task 2; `showMark` from `results/marks.ts`; `WatchedIcon` from `results/icons.tsx`; `routePath` from `router.ts`; `noteFeature` from `store`
- Produces:

```ts
export interface TitleSearchProps {
    catalogue: Catalogue;
    availability: Availability | null;
    settings: Settings;
    marks: Marks | null;
    query: string;
    onQuery(q: string): void;
    onPick(show: Show): void;
    rowAction?(show: Show): ReactNode;
    label?: string; // default 'Search shows'
    /** Focus the input on mount. */
    autoFocus?: boolean;
}
export function TitleSearch(props: TitleSearchProps): JSX.Element;
export function yearsText(show: Show): string; // '2014–2016', '2019–' when on_air with no end, '2014', or ''
```

- [ ] **Step 1: Commit the privacy doc** on its own: `docs(privacy): count search use as a weekly flag`. The row gains `search (searched for a show)`, and the sentence becomes "no filter values, services, shows, stars, terms or searches".
- [ ] **Step 2: Write the failing tests.**
  - PHP: in `UsageEndpointsTest`, a ping with `features: ['search']` is accepted and counted. In `AdminUsageTest`, the report has a `search` key.
  - `usage.test.ts`: `noteFeature('search')` is sent in the next ping's features.
  - `TitleSearch.test.tsx`, using the fixtures and `vi.mock('../../store', …)` for `noteFeature` as other screen tests do:
    - `empty query shows the hint and no count`.
    - `typing calls onQuery; with a query it shows the count ('1 show' / 'N shows') in a polite live region`.
    - `no matches says No shows match “zzz”.`
    - `a Not-for-me result shows "Marked Not for me"; a term-only result shows "Trope: Vampires"; a hidden term-only result shows only the reason`.
    - `the watched check shows for a watched show`.
    - `the streaming note shows for no region with a link to /setup/1, and for availability null`.
    - `40 rows, then Show more adds 40 and focuses the 41st row; a new query goes back to 40` (build 90 matching shows in the test catalogue).
    - `a plain click calls onPick and prevents default; a ctrl- or meta-click doesn't call onPick`.
    - `rowAction renders next to the link, not inside it`.
    - `noteFeature('search') once`: type "a", then "ab", clear, then type "c". It's called exactly once. A query of spaces and punctuation doesn't call it.
    - `yearsText` cases.
- [ ] **Step 3: Run** `npx vitest run resources/js/app/search resources/js/store/usage.test.ts` and `php artisan test --filter='UsageEndpointsTest|AdminUsageTest'`. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - Add `'search'` to both `FEATURES` lists.
  - `TitleSearch` memoizes `prepareSearch(catalogue)` on `catalogue`, and `searchShows` on `[prepared, query]`. It keeps `shown` state (40) and resets it when the query changes. It uses a `useRef` flag for the one `noteFeature` call, set when `normalize(query).length > 0`.
  - Markup: a `<label>`, then `<input type="search" enterKeyHint="search" autoComplete="off" spellCheck={false}>`, where Enter blurs. Then the note, if any. Then `<p aria-live="polite">` with the hint, count or no-match text. Then a `<ul>` of rows.
  - Each row: `<a href={routePath({name:'show',id})} data-show-id>` with the title, check, years and the one extra line, followed by `rowAction?.(show)`.
  - The no-region note's link uses `navigate({ name: 'setup', step: 1 })` on a plain click.
  - CSS: rows at least 44px, the input font at least 16px, design tokens only, `.lw-app-search__reason` in the muted warning color and `.lw-app-search__term` in the muted text color.
- [ ] **Step 5: Run** the Step 3 commands, plus `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(search): add the reusable TitleSearch component and the search usage flag`

### Task 4: The `/search` route, the Search screen, Back, and Home's button

**Files:**
- Modify: `resources/js/app/router.ts` (`Route` gains `{ name: 'search' }`; `parseRoute`, `routePath`; `SEARCH_FROM_LIST`, `SHOW_FROM_SEARCH`, `backFromShow`)
- Modify: `resources/js/app/App.tsx` (renders `<Search key={attempt} settings={read.settings} />`)
- Modify: `routes/web.php`, `resources/js/sw-routing.js` (`SHELL_ROUTE` gains `search`)
- Modify: `resources/js/app/results/BottomNav.tsx` (`current` gains `'search'`: the Shows tab is current there and calls `leaveSearch()`)
- Modify: `resources/js/app/screens/ShowDetail.tsx` (the back link uses `backFromShow()`, with the label "Back to search" when `history.state.from === 'search'`)
- Modify: `resources/js/app/screens/Home.tsx` (the search button; `Place.showId` optional; the restore code focuses the search button when there's no `showId`)
- Create: `resources/js/app/screens/Search.tsx`
- Test: `resources/js/app/router.test.ts`, `resources/js/sw-routing.test.ts`, `tests/Feature/AppShellTest.php`, `resources/js/app/screens/Search.test.tsx` (create), `resources/js/app/screens/ShowDetail.test.tsx`, `resources/js/app/screens/Home.test.tsx`

**Interfaces:**
- Consumes: Task 3's `TitleSearch`
- Produces (router):
  - `SEARCH_FROM_LIST = { from: 'list' } as const`
  - `SHOW_FROM_SEARCH = { from: 'search' } as const`
  - `backFromShow(): void`, which calls `history.back()` when `history.state.from` is `'list'` or `'search'`, and otherwise `navigate({ name: 'home' })`
  - `leaveSearch(): void`, which calls `history.back()` when `history.state.from === 'list'`, and otherwise `navigate({ name: 'home' })`
  - `backToList()` is unchanged.

- [ ] **Step 1: Write the failing tests.**
  - Router: `parseRoute('/search')` is `{ name: 'search' }`, `routePath` round-trips it, `parseRoute('/search/')` is `null`, and `backFromShow` and `leaveSearch` each follow both branches.
  - sw-routing: `/search` is `'shell'` and `/search/` is `'network'`. AppShellTest: a `'search' => ['/search']` case.
  - `Search.test.tsx`, with `loadCatalogue` and `loadAvailability` mocked as in `Home.test.tsx`:
    - `typing shows results and saves the query in history.state.search.query, keeping from`.
    - `mounting with history.state { from:'list', search:{ query:'carm' } } shows the query and results, and the input isn't focused`.
    - `an empty mount focuses the input`.
    - `picking a result navigates to /show/:id with state { from:'search' }`.
    - `the back link and the Shows tab go back when from is 'list', and home otherwise`.
    - `offline catalogue shows the offline alert`.
    - `availability failing still shows results, with the no-availability note`.
    - `onDataUpdated('/api/shows') with a new catalogue updates results`.
  - `ShowDetail.test.tsx`: with state `{ from: 'search' }`, the back link's name is "Back to search" and a click calls `history.back()`. Otherwise it's "Back to your shows", as today.
  - `Home.test.tsx`: the header has a link named "Search shows" to `/search`. A click saves `{ list: { shown, scrollY } }` with no `showId` and navigates with `{ from: 'list' }`. Remounting Home with that state scrolls to `scrollY` and focuses the search button.
- [ ] **Step 2: Run** `npx vitest run resources/js/app/router.test.ts resources/js/sw-routing.test.ts resources/js/app/screens` and `php artisan test --filter=AppShellTest`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Search screen:** a header with the back link (`lw-app-show__back` look, `BackIcon`, aria-label "Back to your shows", calling `leaveSearch()`) and `<h1>Search</h1>`. Then `TitleSearch`, with `autoFocus` only when the restored query is empty. Then `BottomNav current="search"`.
  - **Data:** load the catalogue and availability separately, so an availability failure leaves `availability = null` and still shows results. Re-load each on `onDataUpdated` for its own route.
  - **The query in history:** `onQuery` does `history.replaceState({ ...(history.state ?? {}), search: { query } }, '', location.pathname)`.
  - **Home:** the button is an `<a href="/search" aria-label="Search shows">` with `SearchIcon`, in the header row. On a plain click: `history.replaceState({ list: { shown, scrollY: window.scrollY } }, …)`, then `navigate({ name: 'search' }, { state: SEARCH_FROM_LIST })`. Extend `savedPlace()` so `showId` may be missing, and in the restore `useLayoutEffect`, focus the search button when it is.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck` and `php artisan test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): add the Search screen, opened from Your Shows`

### Task 5: Check the phone layout, then open the PR

**Files:**
- Modify: `CHANGELOG.md`, only if the release branch keeps an Unreleased section. Leave it alone otherwise; the release skill writes it.

- [ ] **Step 1:** Run `vendor/bin/pint --test`, `npm test`, `npm run typecheck`, `php artisan test` and `npm run build:assets`. All should pass (never `npm run build`).
- [ ] **Step 2:** Follow `docs/runbooks/phone-layout-check.md` at 360px: the Home header with the search button; the Search screen with a long title, a hidden reason line, a term line, the no-region note and Show more; and the show page reached from search, with "Back to search". Nothing should be clipped or scroll sideways, and every target should be 44px or more.
- [ ] **Step 3:** Push `claude/title-search` and open the PR into `release/1.1.0` with `gh pr create --base release/1.1.0`. The body should say what was built, link the spec, include the testing notes from Step 2, and end with the Claude Code attribution line.
