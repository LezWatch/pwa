# Results, Filter Sheet and Empty State Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the placeholder Home with B1 "Your Shows": a filtered and sorted list of the person's streamable shows, the B2 filter sheet, and the B3 "nothing matches" state. All filtering runs on the phone.

**Architecture:** A pure engine in `resources/js/app/results/filter.ts` filters and sorts the catalogue against `Settings` and availability. `suggest.ts` builds B3's suggestions by re-running the engine with one filter loosened at a time, and `labels.ts` holds every display string. Presentational components (`ShowCard`, `ChipRow`, `BottomNav`, `NothingMatches`, `FilterSheet`) sit under `results/`. `screens/Home.tsx` loads the data, owns the current settings, and opens the sheet as an overlay with a same-address history entry, so back closes it.

**Tech Stack:** React 18.3, TypeScript, Vite, Vitest with jsdom and Testing Library, `fake-indexeddb` for the store, and the LezWatch design-system bundle (`Card`, `Button`, `Alert`).

**Spec:** `docs/superpowers/specs/2026-12-03-results-and-filters-design.md`. Read it before any task. Where this plan and the spec differ, the spec wins.

## Global Constraints

- **Privacy:** only `resources/js/app/data.ts` may call `fetch`, `XMLHttpRequest` or `sendBeacon`. Filtering, counting and suggestions make no request.
- **Layout and accessibility:** 390x844 layout, a centred column up to `max-width: 30rem`, rem sizing, touch targets of at least 44px, and real `<button>` and `<a>` elements with accessible names. Status is always written out in words, never shown by colour alone. No emoji (✓ ✕ ★ are text glyphs, as setup uses them). Light mode only.
- **Design system:** use the bundle's `Card`, `Button` and `Alert` from `resources/js/app/design.ts`. New CSS goes in `resources/js/app/app.css`, using `var(--…)` tokens, never copied token values.
- **No changes** to the store schema, `router.ts` routes, `routes/web.php`, `resources/js/sw*` or `App.tsx`.
- **Screens import the store only from `resources/js/store/index.ts`.**
- **Tests run on the host:** `npm test`, `npm run typecheck`, `npm run build:assets`, `node scripts/check-built-urls.mjs`. Never `npm run build`, and never run tests in the app container.
- **Git:** no commits or pushes until Mika asks. Each task ends with a checkpoint (tests green), not a commit. Never bare `git stash`. zsh: write `gh` flags out in full.
- **The safety rule:** nothing changes `hideQueerDeath`, `triggers` or `showAnti` except a direct tap by the person. Suggestions never touch `hideQueerDeath` or `showAnti`.

## Review Focus

The conditions most likely to bite a person that the spec doesn't spell out, most likely first. Each has a test in the owning task.

1. **The back gesture after applying.** Apply calls `history.back()` to drop the sheet's entry. If that entry isn't there (it was cleaned up after a reload), `history.back()` would leave Home. Close by `history.back()` only when `history.state?.sheet === 'filters'`. Test in Task 7.
2. **A double tap on "Show N Shows".** Two saves and two `history.back()` calls would leave Home. Apply is guarded by a busy flag. Test in Task 5.
3. **Saved trope ids the catalogue no longer has.** They must not produce an "undefined" chip, an "undefined" excluded suggestion, or a phantom include filter that hides everything. Tests in Tasks 1, 2 and 3.
4. **Odd availability entries:** a provider id missing from `providers`, a provider with `service: null`, or a region holding only `rent` or `buy`. These must not crash and must not count. Test in Task 1.
5. **`data-updated` while the sheet is open.** The reload waits until the sheet closes, so the count and list don't change under the person's finger. Test in Task 7.

---

### Task 0: Branch

**Files:** none

- [ ] **Step 1:** `git fetch origin && git switch -c claude/0.0.9-results origin/release/0.0.9 --no-track`. The untracked spec and plan come along.
  - Expected: `git log -1 --oneline` shows `origin/release/0.0.9`'s tip, and `git status --short` lists only the two new docs.
- [ ] **Step 2:** `npm test && npm run typecheck`. Expected: green before any change.

### Task 1: The filter engine and sort

**Files:**
- Create: `resources/js/app/results/filter.ts`
- Test: `resources/js/app/results/filter.test.ts` (node environment)

**Interfaces:**
- Consumes: `Catalogue`, `Availability`, `Show` from `../types`; `Settings` from `../../store`.
- Produces:
  ```ts
  export interface Result { show: Show; services: string[] } // the person's services the show streams on, ordered
  export const STREAMING_OFFERS: readonly OfferType[];       // ['flatrate', 'free', 'ads']
  export function regionKnown(a: Availability, s: Settings): boolean;
  export function orderServices(slugs: Iterable<string>, a: Availability, region: string): string[];
  export function showServices(show: Show, a: Availability, s: Settings): string[];
  export function passesFilters(show: Show, s: Settings, c: Catalogue): boolean; // every filter except streaming
  export function compareShows(x: Show, y: Show): number;
  export function filterShows(c: Catalogue, a: Availability, s: Settings): Result[]; // filtered and sorted
  ```

Tests build a small catalogue and availability inline with helpers (`show(overrides)`, `avail(shows)`, `settings(overrides)` over `defaultSettings()` with `region: 'US'`, `services: ['netflix']`, `setupComplete: true`). Don't use the JSON fixtures here, so each rule's test shows its own data.

- [ ] **Step 1: Write the failing tests**, one `it` per line:
  - **Streaming:**
    - `flatrate`, `free` and `ads` each count;
    - `rent` and `buy` alone don't;
    - a provider whose `service` is an unpicked service doesn't;
    - another region's offers don't;
    - `services: 'all'` counts any non-null `service`;
    - a provider id missing from `providers`, and one with `service: null`, are skipped without throwing (Review Focus 4);
    - `regionKnown` is false for `region: null` and for a code not in `regions`, and `filterShows` then returns `[]`.
  - **Tropes:**
    - `tropes: {}` hides nothing;
    - with includes `{101: 'include', 102: 'include'}`, a show with only `102` passes and one with neither is hidden;
    - an excluded trope hides a show even when it has an included one;
    - a saved include id that isn't in `c.terms.tropes` is ignored, so `{999: 'include'}` alone hides nothing (Review Focus 3).
  - **Death:** `hideQueerDeath: true` hides `queer_death: true`, and `false` shows it.
  - **Triggers:**
    - for each of the four levels, the exact set of `low`/`med`/`high` hidden;
    - `trigger: null` passes at `hide-any`.
  - **Stars:**
    - `starsOnly` with `['gold']` passes gold and hides silver, bronze and unstarred;
    - `anti` is hidden with `showAnti: false`, even with no other filter;
    - `anti` passes with `showAnti: true`, with `starsOnly` both on and off;
    - `starsOnly` with `starTiers: []` passes only `anti` when `showAnti` is on, and nothing otherwise.
  - **Order of services:**
    - the services come in the region's `services` order, then others by name;
    - `Result.services` lists only picked services, deduplicated (Netflix via `flatrate: [8]` and `ads: [1796]` appears once).
  - **Sort (`compareShows`):**
    - by `lwtv_score` descending;
    - `null` score last;
    - ties by title with numeric collation (`'Show 2'` before `'Show 10'`);
    - equal titles by `id` ascending.
- [ ] **Step 2:** `npx vitest run resources/js/app/results/filter.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** in `filter.ts`.
  - Known trope ids come from `c.terms.tropes`.
  - Make one module-level `Intl.Collator('en', { sensitivity: 'base', numeric: true })`.
  - `filterShows` = `c.shows`, kept when `showServices(...).length > 0 && passesFilters(...)`, sorted with `compareShows`.
  - With `'all'`, `showServices` returns every service the show streams on in the region, ordered.
- [ ] **Step 4:** run the same command. Expected: PASS.
- [ ] **Step 5: Checkpoint:** `npm test && npm run typecheck` green.

### Task 2: Suggestions for B3

**Files:**
- Create: `resources/js/app/results/suggest.ts`
- Test: `resources/js/app/results/suggest.test.ts` (node)

**Interfaces:**
- Consumes: `filterShows`, `showServices` from Task 1.
- Produces:
  ```ts
  export type Suggestion =
      | { kind: 'services'; label: 'Add more streaming services'; added: number }
      | { kind: 'patch'; label: string; patch: Partial<Settings>; added: number };
  export type EmptyReason = 'tropes' | 'filters' | 'no-shows-on-services';
  export interface Empty { reason: EmptyReason; suggestions: Suggestion[] }
  export const TRIGGER_LADDER: readonly Settings['triggers'][]; // ['hide-any', 'hide-med-high', 'hide-high', 'show-all']
  export function nothingMatches(c: Catalogue, a: Availability, s: Settings): Empty; // call only when filterShows is empty
  ```

**The rules.** `added` is `filterShows(c, a, {...s, ...patch}).length`, since the current count is 0.
- **`reason`:**
  - `'no-shows-on-services'` when no show in the catalogue has `showServices(...)` non-empty;
  - otherwise `'tropes'` when any known trope is included;
  - otherwise `'filters'`.
- **With `'no-shows-on-services'`,** only the services suggestion is a candidate.
- **The candidates, in this tie-break order:**
  1. **services:** not offered when `s.services === 'all'`. `added` is the count with `services: 'all'`.
  2. **triggers:** walk `TRIGGER_LADDER` from the step after the current level and take the first level whose `added > 0`. Labels:
     - `hide-med-high`: "Hide only Medium and High warnings";
     - `hide-high`: "Hide only High warnings";
     - `show-all`: "Show all warnings".
  3. **stars** (only when `starsOnly`):
     - if some tiers are missing and `{starTiers: ['gold','silver','bronze']}` adds shows, the label is "Include " plus the missing tier names, joined like "Silver and Bronze" or "Silver, Bronze and Gold" in gold, silver, bronze order, plus " stars". For example "Include Silver and Bronze stars", or "Include Gold stars" for one tier.
     - Otherwise `{starsOnly: false}` with the label "Show shows without a star", if it adds shows.
  4. **includes:** "Clear included tropes", with the patch keeping only the `exclude` entries.
  5. **excludes:** one per known excluded trope, by trope name: "Stop excluding {name}", with the patch removing that id.
- **Then:** drop `added === 0`, sort by `added` descending (stable, so the order above breaks ties), and keep the first 3.
- **Never** a patch touching `hideQueerDeath` or `showAnti`.

- [ ] **Step 1: Write the failing tests:**
  - each candidate appears only when it adds shows;
  - triggers jump from `hide-any` straight to `hide-high` when `hide-med-high` adds nothing;
  - "Include Silver and Bronze stars" from `['gold']`, and "Show shows without a star" when all tiers are picked;
  - ranking by `added`, and the cap of 3;
  - an excluded trope not in the catalogue produces no suggestion (Review Focus 3);
  - `reason` in all three cases;
  - with `'no-shows-on-services'`, the only suggestion is services;
  - with `hideQueerDeath` the only thing hiding shows, `suggestions` is `[]` and no patch has `hideQueerDeath` or `showAnti` keys (loop over all results in every test via a shared `expectSafe(empty)` helper).
- [ ] **Step 2:** `npx vitest run resources/js/app/results/suggest.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `nothingMatches` in `suggest.ts`.
- [ ] **Step 4:** run it again. Expected: PASS.
- [ ] **Step 5: Checkpoint:** `npm test && npm run typecheck`.

### Task 3: Labels

**Files:**
- Create: `resources/js/app/results/labels.ts`
- Test: `resources/js/app/results/labels.test.ts` (node)

**Interfaces:**
- Consumes: `Result`, `orderServices` from Task 1.
- Produces:
  ```ts
  export interface Chip { key: string; icon: '✓' | '✕' | null; text: string; name: string } // name: accessible name
  export interface CardText { meta: string; serviceStar: string; score: string | null; warning: string }
  export function headerLine(a: Availability, s: Settings): string;
  export function chips(c: Catalogue, s: Settings): Chip[];
  export function cardText(r: Result, c: Catalogue, a: Availability): CardText;
  export function countLabel(n: number): string;  // "1,204 shows", "1 show", "0 shows"
  export function applyLabel(n: number): string;  // "Show 1,204 Shows", "Show 1 Show", "Show 0 Shows"
  export const TRIGGER_SEGMENTS: ReadonlyArray<{ value: Settings['triggers']; short: string; name: string }>;
  export const TRIGGER_HELP: Record<Settings['triggers'], string>;
  ```

**The exact strings:**
- **`headerLine`:**
  - the region name, then " · ", then the service names in `orderServices` order;
  - more than three gives the first three plus " +N more", e.g. "United States · Netflix, Max, Prime Video +2 more";
  - `'all'` gives "United States · All services".
  - Numbers use `toLocaleString('en-US')`.
- **`chips`, in this order:**
  1. known included tropes by name: icon ✓, name "{trope}, included, open filters";
  2. known excluded tropes by name: icon ✕, name "{trope}, excluded, open filters";
  3. the trigger level, if not `show-all`: "Hiding High", "Hiding Medium and High" or "Hiding any warning";
  4. stars, if `starsOnly`: "Starred only" when all three are picked, otherwise the tiers joined in gold, silver, bronze order plus " only" ("Gold and Silver only"), and "No star picked" when the list is empty;
  5. "Showing Black stars" when `showAnti`.
  - The non-trope chips have `icon: null` and name "{text}, open filters". `key` is unique.
- **`cardText`:**
  - `meta`: "2019 · TV Show", with the year left out when null and the format from `formats[0]`'s term name (left out when missing);
  - `serviceStar`: "{first service name}" plus " +N" when there are more, then " · " and "Gold star", "Silver star", "Bronze star", "Black star" or "No star";
  - `score`: `String(lwtv_score)`, or `null`;
  - `warning`: "Low warning", "Medium warning", "High warning" or "No warning listed".
- **`TRIGGER_SEGMENTS`:**
  - `show-all`: short "Show all", name "Show all warnings";
  - `hide-high`: "Hide High" / "Hide High warnings";
  - `hide-med-high`: "Hide Med+" / "Hide Medium and High warnings";
  - `hide-any`: "Hide any" / "Hide any warning".
- **`TRIGGER_HELP`:**
  - `show-all`: "Showing every show, whatever its warning.";
  - `hide-high`: "Hiding shows with High warnings. Unrated shows always appear.";
  - `hide-med-high`: "Hiding shows with Medium or High warnings. Unrated shows always appear.";
  - `hide-any`: "Hiding shows with any warning. Unrated shows always appear."

- [ ] **Step 1: Write the failing tests** for every string above, including:
  - "+N more" at four services, and none at three;
  - the card's "+1";
  - "No warning listed" for `trigger: null`;
  - `score: null` for no score;
  - chips skipping unknown trope ids (Review Focus 3);
  - `countLabel(1204) === '1,204 shows'`.
- [ ] **Step 2:** `npx vitest run resources/js/app/results/labels.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `labels.ts`.
- [ ] **Step 4:** run it again. Expected: PASS.
- [ ] **Step 5: Checkpoint:** `npm test && npm run typecheck`.

### Task 4: ShowCard, ChipRow and BottomNav

**Files:**
- Create: `resources/js/app/results/ShowCard.tsx`, `ChipRow.tsx`, `BottomNav.tsx`, `icons.tsx`
- Modify: `resources/js/app/app.css` (the card grid, the chip row, the nav)
- Test: `resources/js/app/results/parts.test.tsx` (jsdom)

**Interfaces:**
- Consumes: `CardText`, `Chip` from Task 3; `navigate` from `../router`; `Card` from `../design`.
- Produces:
  ```tsx
  export function ShowCard(props: { title: string; text: CardText }): JSX.Element;
  export function ChipRow(props: { chips: Chip[]; onOpen(from: HTMLElement): void }): JSX.Element;
  export function BottomNav(props: { onFilters(from: HTMLElement): void }): JSX.Element;
  // icons.tsx: SlidersIcon, GlobeIcon, TvIcon, SearchIcon — inline SVG, aria-hidden, currentColor
  ```

**The parts:**
- **`ShowCard`:**
  - an `<article>` wrapping `<Card title={title}>`;
  - the body lines: `meta`, `serviceStar`, the score (`<span class="…__score">84</span> / 100`, or "N/A"), and `warning`.
- **`ChipRow`:**
  - a `<div role="group" aria-label="Active filters">` that scrolls sideways;
  - first, a "Filters" `<button>` with `SlidersIcon`;
  - then one `<button aria-label={chip.name}>` per chip, showing the icon (`aria-hidden`) and the text;
  - every button calls `onOpen(event.currentTarget)`.
- **`BottomNav`:**
  - `<nav aria-label="Main">` with three items, each an icon above a label;
  - **Shows:** `<a href="/" aria-current="page">`;
  - **Filters:** a `<button>` calling `onFilters`;
  - **Region:** `<a href="/setup/1">` whose click does `preventDefault()` then `navigate({ name: 'setup', step: 1 })`.
- **CSS:**
  - `.lw-app-cards` is a two-column grid;
  - the nav is `position: fixed` at the bottom with `padding-bottom: env(safe-area-inset-bottom)`;
  - Home's `main` gets bottom padding so the nav covers nothing.

- [ ] **Step 1: Write the failing tests:**
  - the card shows "84 / 100" text, and "N/A" for null;
  - the chip buttons have accessible names like "Law enforcement, included, open filters";
  - a chip click calls `onOpen` with that button;
  - the nav has exactly three items, Shows with `aria-current="page"`, and Region navigating to `/setup/1`;
  - the Filters nav button calls `onFilters`.
- [ ] **Step 2:** `npx vitest run resources/js/app/results/parts.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the four files and the CSS.
- [ ] **Step 4:** run it again. Expected: PASS.
- [ ] **Step 5: Checkpoint:** `npm test && npm run typecheck`.

### Task 5: The filter sheet (B2)

**Files:**
- Create: `resources/js/app/results/FilterSheet.tsx`
- Modify: `resources/js/app/app.css` (the segmented control, tier chips, trope chips, the sticky apply bar)
- Test: `resources/js/app/results/FilterSheet.test.tsx` (jsdom, using `tests/Fixtures/app/*.json`)

**Interfaces:**
- Consumes: `filterShows` (Task 1); `applyLabel`, `TRIGGER_SEGMENTS`, `TRIGGER_HELP` (Task 3); `defaultSettings` from the store; `Switch` from `../ui/Switch`.
- Produces:
  ```tsx
  export interface FilterSheetProps {
      catalogue: Catalogue;
      availability: Availability;
      settings: Settings;
      onApply(draft: Settings): Promise<void>; // Home saves, then closes
      onClose(): void;                          // discard
  }
  export function FilterSheet(props: FilterSheetProps): JSX.Element;
  export function nextTrope(v: 'include' | 'exclude' | undefined): 'include' | 'exclude' | undefined; // any→include→exclude→any
  ```

**The sheet:**
- **The dialog:** `role="dialog" aria-modal="true" aria-labelledby="filters-title"`, reusing `.lw-app-sheet`. The draft is state initialised from `settings`.
- **On mount:**
  - focus the `h2#filters-title` (`tabIndex={-1}`);
  - Escape calls `onClose`, and so does a click on the backdrop (outside `.lw-app-sheet__panel`);
  - Tab and Shift+Tab wrap inside the panel.
- **The top:** the "Filters" heading, a "Reset" link-button, and a ✕ button named "Close filters".
  - Reset sets the draft to `{...defaultSettings(), region, services, setupComplete}` from the current draft.
- **The body:**
  - **The death switch:** `Switch` with the label "Hide shows where a queer character dies".
  - **Trigger warnings:** a `fieldset` and `legend` "Trigger warnings", then four radio inputs styled as segments. Each shows `short` and has `aria-label={name}`. Under it is a `<p>` with `TRIGGER_HELP[draft.triggers]`.
  - **Stars:**
    - the `Switch` "Only show starred shows";
    - three `<button aria-pressed>` tier chips, Gold, Silver and Bronze, each with a `★` in `.lw-app-star--{tier}`, and `aria-disabled` plus ignored clicks while `starsOnly` is off;
    - the `Switch` "Show Black-star shows", disabled with the description "None right now" when no catalogue show has `star: 'anti'`.
  - **Tropes:**
    - the `legend` "Tropes", then the hint "Tap to cycle: Any, Include (must have one), Exclude.";
    - one `<button>` per trope, showing ✓ or ✕ (`aria-hidden`) and the name;
    - the accessible name is "{name}, included", "{name}, excluded" or "{name}, any";
    - the order is included, excluded, then the rest, each by name, worked out once on mount (`useState(() => …)`), so it doesn't change while the person taps.
- **The apply bar,** fixed at the bottom of the panel:
  - a `Button` with `applyLabel(filterShows(catalogue, availability, draft).length)`, using `useMemo` on the draft;
  - when `draft.starsOnly && draft.starTiers.length === 0` it's disabled, with the hint "Pick at least one star, or turn this off.";
  - the click sets `busy`, then `await onApply(draft)`; while busy, further clicks do nothing (Review Focus 2).

- [ ] **Step 1: Write the failing tests** (render with the fixtures, US and `['netflix']`):
  - the apply label counts live: with the defaults it's "Show 2 Shows" (US Netflix in the fixture: Precinct Nine and Harbor Street; Quiet Coast is hidden by the death switch and Cross Fade by anti), and turning the death switch off makes it "Show 3 Shows";
  - a trope chip cycles any, then included, then excluded, then any, with its accessible name following;
  - the trope order doesn't change after a tap;
  - the tier chips are disabled while the switch is off;
  - the empty-tier hint disables apply;
  - Reset brings the draft back to the defaults and calls neither callback;
  - Escape and ✕ call `onClose`, not `onApply`;
  - apply calls `onApply` once with the draft, even on a double click (Review Focus 2);
  - focus lands on the heading.
- [ ] **Step 2:** `npx vitest run resources/js/app/results/FilterSheet.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `FilterSheet.tsx`, `nextTrope` and the CSS.
- [ ] **Step 4:** run it again. Expected: PASS.
- [ ] **Step 5: Checkpoint:** `npm test && npm run typecheck`.

### Task 6: Nothing matches (B3)

**Files:**
- Create: `resources/js/app/results/NothingMatches.tsx`
- Test: `resources/js/app/results/NothingMatches.test.tsx` (jsdom)

**Interfaces:**
- Consumes: `Empty`, `Suggestion` from Task 2; `SearchIcon` from Task 4.
- Produces:
  ```tsx
  export function NothingMatches(props: {
      empty: Empty;
      regionName: string;
      onSuggestion(s: Suggestion): void;
      onReset(): void;
  }): JSX.Element;
  ```

**The copy, exactly:**
- the `SearchIcon` in a pink circle, then `<h2>No shows match yet</h2>`;
- **`tropes`:** "A show needs <strong>at least one</strong> of your included tropes, and every other filter has to fit too. Loosen one and your list will grow.";
- **`filters`:** "No show on your services fits every filter you've set. Loosen one and your list will grow.";
- **`no-shows-on-services`:** "We don't know of any shows on your services in {regionName} yet. Try adding another service.";
- one outlined `<button>` per suggestion, with its `label`;
- then a "Reset all filters" link-button calling `onReset`.

- [ ] **Step 1: Write the failing tests:** the three texts, the buttons in the given order calling `onSuggestion` with that suggestion, and Reset.
- [ ] **Step 2:** `npx vitest run resources/js/app/results/NothingMatches.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4:** run it again. Expected: PASS.
- [ ] **Step 5: Checkpoint:** `npm test && npm run typecheck`.

### Task 7: Home, "Your Shows" (B1)

**Files:**
- Modify: `resources/js/app/screens/Home.tsx` (rewrite; `summarise()` and "Change my choices" go)
- Modify: `resources/js/app/screens/Home.test.tsx` (keep the two update-prompt tests; mock `../data` as `Region.test.tsx` does, and reset the store with `closeDb()` and `__resetForTests()`)
- Modify: `resources/js/app/app.css`

**Interfaces:**
- Consumes: everything in Tasks 1 to 6; `loadCatalogue`, `loadAvailability`, `onDataUpdated`, `OfflineError` from `../data`; `saveSettings`, `resetFilters` from the store; `useReport`; `useInstallPrompt`; `useUpdateReady`.
- Produces: `export function Home({ settings }: { settings: Settings }): JSX.Element`, the same signature `App.tsx` already uses.

**The behaviour:**
- **State:**
  - `settings` is local state initialised from the prop. `App` re-renders with its old read after `popstate`, so the prop is ignored after mount.
  - Also kept: `data: { catalogue, availability, fromCache } | null`, `offline`, `sheetOpen`, `shown` (40).
- **Loading:** `Promise.all([loadCatalogue(), loadAvailability()])`. `fromCache` is either one's.
  - An `OfflineError` shows the `Alert` (tone `warning`, label "Offline"): "You're offline, and the show list hasn't downloaded yet. Connect once to see your shows."
  - Other errors go to `report`.
- **`data-updated`:** reload only that route's file. While `sheetOpen`, remember it and reload when the sheet closes (Review Focus 5).
- **On mount:** if `history.state?.sheet === 'filters'`, `history.replaceState(null, '', location.pathname)`.
- **Layout:**
  - **The header:** the toaster logo (`docs/design/system/assets/Logos/lwtv-toaster.svg`, as in `SetupLayout`), `<h1>Your Shows</h1>`, and `headerLine`.
  - **Then:** the update `Alert` and the install `Button`, both as today.
  - **The chip row:** `ChipRow`.
  - **The death switch:** `Switch`. A tap does `saveSettings({ hideQueerDeath })`, then `setSettings(returned)`.
  - **The list area:**
    - if `!regionKnown`, show "Choose your country to see shows." and a `Button` that navigates to `/setup/1`;
    - otherwise, if the results are empty, show `NothingMatches`;
    - otherwise show `<p aria-live="polite">{countLabel(n)}</p>`, the "Showing the last saved list." note when `fromCache`, the grid of the first `shown` cards, and a "Show more" `Button` while `shown < n`.
    - `shown` goes back to 40 whenever `settings` changes.
  - **At the bottom:** `BottomNav`.
- **Opening the sheet** (from a chip, the Filters chip, or the nav): remember the `from` element, `history.pushState({ sheet: 'filters' }, '', location.pathname)`, then `setSheetOpen(true)`.
- **Closing:**
  - A `popstate` listener closes the sheet when `history.state?.sheet !== 'filters'`.
  - `closeSheet()` calls `history.back()` when `history.state?.sheet === 'filters'`. Otherwise it just sets the state (Review Focus 1).
  - After closing, focus goes back to the remembered element.
- **`onApply(draft)`:** `const next = await saveSettings(draft); setSettings(next); closeSheet();`. An error goes to `report`.
- **Suggestions:**
  - `kind: 'services'` navigates to `{ name: 'setup', step: 1 }`;
  - `kind: 'patch'` does `saveSettings(patch)` and then `setSettings`;
  - Reset does `resetFilters()` and then `setSettings`.

- [ ] **Step 1: Write the failing tests** (fixtures, settings US with `['netflix']` and `setupComplete`):
  - **The list:**
    - the header reads "United States · Netflix";
    - the cards appear in sort order;
    - the count line;
    - "Show more" appears only past 40 (build a catalogue clone with 45 Netflix shows) and adds the rest.
  - **The death switch:** it saves, and the count changes.
  - **Opening the sheet:** a chip opens it, `history.state.sheet` is `'filters'`, and `history.back()` closes it.
  - **Applying:** it saves the draft, closes the sheet, and leaves `location.pathname === '/'` with `history.state` not `'filters'`.
  - **Review Focus 1:** with `history.replaceState(null, '', '/')` while the sheet is open, applying closes it without `history.back()`. Spy on `history.back` and expect no call.
  - **Review Focus 5:** with the sheet open, firing the mocked `onDataUpdated` callback doesn't call `loadCatalogue` again until the sheet closes.
  - **The other states:**
    - with `hide-any`, `starsOnly` and `['gold']`, plus includes, B3 shows the tropes text;
    - a suggestion button saves its patch;
    - the region `'ZZ'` shows "Choose your country to see shows.";
    - an offline load shows the offline text;
    - the nav has three items.
- [ ] **Step 2:** `npx vitest run resources/js/app/screens/Home.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `Home.tsx` and its CSS.
- [ ] **Step 4:** run it again, then `npx vitest run resources/js/app/App.test.tsx`. Expected: PASS. Fix any `App.test.tsx` assertion that relied on the old "Your list" heading, so it expects "Your Shows".
- [ ] **Step 5: Checkpoint:** `npm test && npm run typecheck`.

### Task 8: Region's "Save" mode

**Files:**
- Modify: `resources/js/app/setup/Region.tsx`
- Modify: `resources/js/app/setup/Region.test.tsx`

**The change:** when `loaded.setupComplete` is true, `continueLabel="Save"`, and saving navigates to `{ name: 'home' }` with a pushed entry, the same as today's `navigate`. During setup it's unchanged.

- [ ] **Step 1: Write the failing tests:**
  - with `setupComplete: true` saved, the button is named "Save", and saving goes to `/` with the region and services saved;
  - with `setupComplete: false`, it's still "Continue" to `/setup/2`. The existing test covers this; keep it.
- [ ] **Step 2:** `npx vitest run resources/js/app/setup/Region.test.tsx`. Expected: FAIL on the new test.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4:** run it again. Expected: PASS.
- [ ] **Step 5: Checkpoint:** `npm test && npm run typecheck`.

### Task 9: Checks, roadmap and PR

**Files:**
- Modify: `docs/plans/2026-11-25-app-roadmap.md` (only the 0.0.9 item in "Next, in order", which the parent session's roadmap PR added)
- Modify: `CHANGELOG.md`, only if the release skill expects entries per PR; check how 0.0.8's entries landed before adding one

- [ ] **Step 1:** `git fetch origin && git merge origin/release/0.0.9`, so the roadmap PR's text is here. Expected: a clean merge.
- [ ] **Step 2:** tick or edit only the 0.0.9 item:
  - note what shipped (B1, B2 and B3, with suggestions worked out on the phone);
  - note what was dropped from #7 and #8: the Settings nav item until 0.0.10, and the card's trope badge and `ScoreMeter`.
- [ ] **Step 3: Run the full checks:**
  - `npm test`
  - `npm run typecheck`
  - `npm run build:assets`
  - `node scripts/check-built-urls.mjs`

  Expected: all pass, and the URL check prints no violations.
- [ ] **Step 4: Look at it in a browser.** The shell and `/api/*` come from Laravel, so `vite` alone isn't enough, and there's no `.claude/launch.json`. Ask Mika whether to use the running Docker stack (with this worktree's built assets) or to skip this. Never rebuild Docker. If it goes ahead, check at 390x844:
  - B1's grid;
  - the sheet opening, back closing it, and apply;
  - B3 with `hide-any`, `starsOnly` and `['gold']`.
- [ ] **Step 5: Stop and ask Mika** to commit and push. After a yes:
  - commit (Conventional Commits, with the attribution line from the session's reminder);
  - push `claude/0.0.9-results`;
  - `gh pr create --repo LezWatch/pwa --base release/0.0.9 --head claude/0.0.9-results --title "feat(app): results list, filter sheet and empty state" --body-file <file>`.
  - The body links #7 and #8 with "Part of", not "Closes", since #7 and #8 each lose one criterion. It lists the dropped criteria and ends with the PR attribution line.
  - Never add `human-reviewed`, and never merge.
