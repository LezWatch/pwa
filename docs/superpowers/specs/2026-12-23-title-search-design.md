# Title Search on the Phone

**Release:** 1.1.0. Branch off and PR into `release/1.1.0`.
**Part of:** the "Tonight" home screen work, piece 2 of 6 (agreed in brainstorming on 2026-12-23).

## Why

The app is moving to answer one question: *what do I watch tonight?* Today the only way to reach a show is to scroll the filtered Shows list. That fails in two cases this work needs:

- **"I know the show I want."** Someone wants to open a show they've heard of, or one they watched, to mark it, rate it or check where it streams. Scrolling a list of hundreds doesn't get them there, and the show may not even be in the list, because of their filters, their services or Not for me.
- **Onboarding (piece 3).** "Shows you've loved" asks people to find a dozen shows by name and mark them Liked. That needs search, and many of those shows won't be on the person's services.

So search finds **every** show in the catalogue, says when one is left out of the list and why, and is built as a component that onboarding can reuse.

## The six pieces, for context

1. Liked and Not-for-me marks (done, PR LezWatch/pwa#209)
2. **Title search on the phone** (this doc)
3. Onboarding step "Shows you've loved" (uses 1 and 2)
4. Similarity ranking and "More like this" on the show page
5. The Tonight home screen and its three modes (option C: Tonight is home, five tabs: Tonight · Shows · Filters · Settings · Help)
6. "On air this week" from a catalogue field WordPress adds

## Goals

- A Search screen at `/search`, opened from a search button in the Your Shows header.
- It searches show titles and the names of three term lists (tropes, genres and networks) over the catalogue already on the phone. It works offline once the catalogue has loaded once.
- It finds every show, including ones the Shows list leaves out. A left-out result says why: "Marked Not for me", "Not on your services" or "Hidden by your filters".
- Tapping a result opens the show page. Back returns to the results, with the query still in the box.
- The search box and results are one reusable component, `TitleSearch`. The caller decides what a tap does and can add a control to each row, so onboarding can make a tap mean "toggle Liked".
- A new usage flag, `search`, says that search was used in the week, never what was typed.

## Non-goals

- Onboarding's "Shows you've loved" step, the Tonight screen and its link to search. Those are pieces 3 and 5.
- Typo tolerance (fuzzy matching). "carmila" finds nothing. It can be added later if testers ask.
- Searching characters, actors, formats or countries.
- Remote search. The LezWatch.TV Meilisearch instance is not used: it breaks offline, and it would send every query off the phone.
- Search history, recent searches or suggestions.
- A search tab in the bottom nav.

## Anti-goals

These would make it a failure even if it worked:

- **A typed query leaves the phone in any form.** The usage flag says only "searched this week".
- **A show the catalogue has can't be found** because the person's filters, services or Not-for-me marks hide it.
- **A hidden result that looks like it's in the list.** Every left-out result says why.
- **Search that only works on its own screen.** If `TitleSearch` depends on the Search screen's route or history, piece 3 has to rebuild it.

## What's there today

- **The catalogue** (`app/data.ts`, `loadCatalogue`) is fetched through the service worker and cached. It has about a thousand shows. Each `Show` has `title`, `year_start`, `year_end`, `on_air` and term id lists (`tropes`, `genres`, `stations`, …). Names are looked up in `catalogue.terms.<kind>`, keyed by the id as a string. Networks are the `stations` terms.
- **Hiding.** The Shows list (`results/filter.ts`, `filterShows`) keeps a show only if `showServices(...)` is non-empty **and** `passesFilters(...)` passes. `passesFilters` returns false at once for Not for me (`marks.hidden`). With no saved region, or one availability no longer has (`regionKnown` false), nothing streams, and Home asks the person to choose a country instead of listing shows.
- **Name order.** `byName` in `filter.ts` is the app's one case- and accent-blind collator.
- **Marks.** `useMarks()` (`results/marks.ts`) reads watched, rated, liked and Not for me once per screen mount. `showMark(marks, id)` gives the green check's label.
- **Routes** (`app/router.ts`) need entries in `parseRoute`, `routePath`, `App.tsx`, the server (`routes/web.php`, tested in `tests/Feature/AppShellTest.php`) and the service worker's `SHELL_ROUTE` (`resources/js/sw-routing.js`, tested in `sw-routing.test.ts`). `/settings/not-for-me` is the latest example.
- **Back from a show.** A show opened from the list carries `SHOW_FROM_LIST` (`{ from: 'list' }`) in its history state. `backToList()` uses `history.back()` when it's there and navigates home otherwise. The show page's back link says "Back to your shows". The bottom nav's Shows tab on a show page also calls `backToList()`.
- **Usage counts.** The feature names are listed in `store/usage.ts` (`FEATURES`), `app/Usage/UsageInput.php` (`FEATURES`), and `docs/privacy/usage.md`. The admin report (`app/Admin/UsageReport.php`) reads the PHP list. `noteFeature(name)` sets a flag for the week.
- **Icons.** `results/icons.tsx` already has `SearchIcon`.

## Approaches considered

How the matching is built:

- **A. Our own matcher, with each catalogue cleaned up once.** Every title and term name is normalized once per loaded catalogue and kept in memory. Each keystroke then compares short strings. This is about 80 lines with no new dependency, it follows the agreed rules exactly, and it's simple to test. It has no typo tolerance.
- **B. MiniSearch.** A small index with prefix search, optional typo tolerance and field weighting, about 7 KB compressed. It has no middle-of-word matching, and its results come back in its own relevance order, so we'd sort them again into our tiers. That would leave it doing only matching and typos, for one more dependency on every phone.
- **C. Fuse.js.** Fuzzy whole-string similarity, about 8 to 9 KB compressed. Short queries get noisy ("vamp" can find "Camp"), multi-word queries need its extended syntax, and the ranking is the hardest to predict or test.
- **D. Meilisearch** (the LezWatch.TV site's instance). Ruled out: remote, so it fails offline and sends every query off the phone, and its index covers more than the app's catalogue.

**Picked: A.** It does exactly what was agreed, adds nothing to the download, and keeps every query on the phone. Typo tolerance is the only thing it gives up, and B can be added later just for that.

Where search lives was also decided. A field at the top of the Shows list would mix hidden shows into a filtered list, and would have to fit around Home's filter-sheet and scroll-restore history code. **Picked: a separate Search screen**, which piece 5's Tonight screen can link to as well.

## Design

### Matching (`app/search/match.ts`, pure, no React)

**Normalizing.** The same steps apply to titles, term names and the query:

1. Unicode NFD, then remove combining marks (so "Amélie" becomes "amelie"), then lowercase.
2. Apostrophes (`'` and `’`), hyphens and periods *inside* a word join its parts: "Don't" becomes "dont", "X-Files" becomes "xfiles". For a string being searched (not the query), each joined part of two or more characters is **also** kept as a word of its own, so "X-Files" has the words `xfiles` and `files`. One-letter parts are dropped, so "t" doesn't match "Don't" and "s" doesn't match "Grey's".
3. Any other character that isn't a letter or digit is a word break: "Carmilla: The Movie" has the words `carmilla`, `the` and `movie`.
4. Empty words are dropped. A query with no words left is an empty query.

**A string matches the query** when **every** query word matches some word in that one string, in any order:

- A **start** match: the string's word starts with the query word.
- A **middle** match: the query word appears later in the string's word. This only counts for query words of **3 or more characters** (my call), so typing "a" doesn't match every title.

All the query's words must match within one string: the title, or one term name. They can't be split across the title and a term.

**Tiers.** Each show gets its best tier. Lower is better, and a show that matches nothing isn't a result:

| Tier | What matched |
|---|---|
| 0 | The title, and the normalized title starts with the whole normalized query (its words joined by single spaces) |
| 1 | The title, every query word a start match |
| 2 | The title, with at least one middle match |
| 3 | A term name, every query word a start match |
| 4 | A term name, with at least one middle match |

Every title match is above every term-only match. Inside a tier, shows are ordered by `byName.compare(title)`, then by id.

**The matched term.** For a tier-3 or tier-4 show, the result carries the term that matched: the first matching one, checking tropes, then genres, then networks, and within a kind the order of the show's id list. Term ids the dictionary doesn't have are skipped.

**Prepared once.** `prepareSearch(catalogue)` builds the normalized words of every title and term name once. The screen memoizes it on the catalogue object, so a reloaded catalogue is prepared again. `searchShows(prepared, query)` returns `SearchHit[]`:

```ts
type TermKind = 'trope' | 'genre' | 'network';
interface SearchHit {
    show: Show;
    tier: 0 | 1 | 2 | 3 | 4;
    /** Only on term-only hits (tiers 3 and 4). */
    term?: { kind: TermKind; name: string };
}
```

An empty query returns `[]`.

### Why a result is left out (`app/search/hidden.ts`)

```ts
type HiddenReason = 'not-for-me' | 'services' | 'filters' | 'not-rated';
function hiddenReason(show: Show, c: Catalogue, a: Availability | null, s: Settings, marks: Marks): HiddenReason | null;
```

The rule is simple: `null` exactly when the Shows list would show the card right now, and otherwise the reason the list leaves it out. So it follows `filterShows` branch for branch.

**With "Only shows I've rated" on** (`settings.ratedOnly`), the list is `ratedShows`: every rated show, whatever the other filters, services or Not for me say. So (my call):

1. A rated show → `null`.
2. Otherwise → `'not-rated'`, "Not rated: your list shows only rated shows".

**Otherwise**, the first that applies wins:

1. `marks.hidden.has(show.id)` → `'not-for-me'`, "Marked Not for me".
2. `showServices(show, a, s)` is empty → `'services'`, "Not on your services".
3. `!passesFilters(show, s, c, marks)` → `'filters'`, "Hidden by your filters".
4. Otherwise `null`. The show is in the list.

**When streaming can't be known** (my call): no saved region, one availability no longer has (`regionKnown` false), or availability didn't load (`a` is `null`). Then the Shows list has no cards at all, so a per-row "Not on your services" would say nothing. Step 2 is skipped, and `TitleSearch` shows one note above the results instead:

- No known region: "Choose your country to see which shows you can stream." with a link to `/setup/1`, the same as Home's "Choose your country" button.
- Availability not loaded: "Streaming details aren't available right now, so this can't say what's on your services."

Steps 1 and 3 still run, so Not for me and filters still show their reasons. `hiddenReason` doesn't produce the note itself: `TitleSearch` works it out from `availability` and `settings`, so onboarding gets it too.

### The reusable component (`app/search/TitleSearch.tsx`)

```tsx
<TitleSearch
    catalogue={catalogue}
    availability={availability}
    settings={settings}
    marks={marks}           // Marks; NO_MARKS while they're read is fine
    query={query}           // controlled: the caller keeps it
    onQuery={setQuery}
    onPick={(show) => …}    // a tap on a row
    rowAction={(show) => …} // optional: a control at the end of each row
    label="Search shows"    // the input's visible label
/>
```

- It owns no route, history entry or data loading. Callers pass the data in and decide what a tap does. That's what lets onboarding reuse it.
- **The input** is `type="search"`, with `enterKeyHint="search"`, `autoComplete="off"` and a visible label. It has the design system's focus ring, and its text is at least 16px so iOS doesn't zoom in. Search runs on every change, with no wait. Enter dismisses the keyboard (blurs the input) and does nothing else.
- **Empty query:** a hint line, "Search titles, tropes, genres and networks."
- **Results:** a count line in an `aria-live="polite"` region ("1 show", "12 shows"), then the rows. 40 rows at first, and "Show more" adds 40, the same as the Shows list. Focus moves to the first added row, as Home does. A new query starts again at 40.
- **No matches:** "No shows match “xyz”." It's in the same live region.
- **Rows** are compact, not the Shows list's cards:
  - When `onPick` is set and `rowAction` isn't, the whole row is one link, `<a href="/show/:id">`. A plain click calls `onPick` (with `preventDefault`), and a modified click is left to the browser, as `ShowCard` does. With `rowAction`, the row is the link plus the action control next to it, never one inside the other.
  - Line 1: the title, with the green watched check (`showMark`) after it.
  - Line 2: the years, shown as `2014–2016`, `2019–` for on air, or `2014` for one year. Blank if there's no `year_start`.
  - Line 3, at most one: the hidden reason if there is one, otherwise the matched term ("Trope: Vampires", "Genre: Comedy", "Network: HBO"). The hidden reason uses a muted warning style, and the term uses the muted text style.
  - Every row is at least 44px tall, and its whole width is the tap target.
- **The usage flag.** The first time the query becomes non-empty during a mount, it calls `noteFeature('search')` once. That's in `TitleSearch` itself, so onboarding's use counts too (my call).

### The Search screen (`app/screens/Search.tsx`, route `/search`)

- **Route** `{ name: 'search' }`, at path `/search`, with entries in `parseRoute`, `routePath`, `resolveRoute` (it needs setup finished, as every route but setup does), `App.tsx`, `routes/web.php`, `AppShellTest`, `SHELL_ROUTE` and the `sw-routing` tests.
- **Layout:** a header with a back link ("Back to your shows", the same look as the show page's) and the title "Search", then `TitleSearch`, then `BottomNav current="search"`. The Shows tab is marked current. Tapping it does what the back link does (below).
- **Data:** it loads the catalogue and availability the way Home does, with `loadCatalogue()`, `loadAvailability()` and `onDataUpdated` to reload. It reads settings from App's prop, and marks with `useMarks()`. Search needs only the catalogue to match. If availability fails offline, results still show, and hidden reasons are worked out with no region (no "Not on your services"). If the catalogue can't load offline, it shows the same offline alert as Home: "You're offline, and the show list hasn't downloaded yet. Connect once to see your shows."
- **The query is kept** in this screen's history entry as `history.replaceState({ search: { query } }, …)` on each change. On mount, it reads it back, so Back from a show restores the query and its results. On a fresh visit, the box is empty. The input gets focus on mount only when the query is empty, so coming Back doesn't pop the keyboard up over the results.
- **Picking a result:** `navigate({ name: 'show', id }, { state: SHOW_FROM_SEARCH })`, where `SHOW_FROM_SEARCH = { from: 'search' }`.

### Back from a show opened from search

- `router.ts` gains `SHOW_FROM_SEARCH` and `backFromShow()`. With `from: 'list'` or `from: 'search'` it uses `history.back()`, and otherwise it navigates home. `backToList()` is kept for the Shows tab and is unchanged. From a show opened from search, the Shows tab still goes to the list, which is `navigate({ name: 'home' })` because `from` isn't `'list'`.
- The show page's back link calls `backFromShow()`. Its label is "Back to search" when `from` is `'search'`, and "Back to your shows" otherwise.

### The search button on Home, and Back to the list

A button in the `Your Shows` header, at the end of the row: an icon-only link to `/search` with `SearchIcon` and the accessible name "Search shows". It's a 44px or larger target, and it's a real `<a href="/search">` that uses `navigate` on a plain click.

**Home keeps its place (my call).** Going to Search and coming Back should land where the person was in the list, the same as Back from a show:

- A plain click on the button first saves the list's place in Home's own entry, as `keepPlace` does for a card, but with no show: `{ list: { shown, scrollY } }`. `Place.showId` becomes optional. `savedPlace()` accepts a place without it, and the restore code then scrolls without focusing a card. After that, the search button is focused, so keyboard and screen-reader users land back where they left.
- It navigates with `{ state: SEARCH_FROM_LIST }`, where `SEARCH_FROM_LIST = { from: 'list' }`.
- The Search screen's back link ("Back to your shows") uses `history.back()` when its entry has `from: 'list'`. Otherwise, after a direct visit or a reload of `/search`, it uses `navigate({ name: 'home' })`. Search's `replaceState` for the query keeps `from` in the state alongside `search`, so the query being saved doesn't lose it.
- The Shows tab on the Search screen behaves like the back link.

### Usage counts

- `search` is added to `FEATURES` in `store/usage.ts` and `app/Usage/UsageInput.php`, at the end of both lists. The admin report picks it up from the PHP list. Its tests are updated for the new key.
- `docs/privacy/usage.md` gains `search` (searched for a show) in the `features` row, and the "never what was chosen" sentence gains "no searches". **The doc is changed first, in its own commit**, as the privacy rule asks.

## Testing

- **Matching (Vitest, `match.test.ts`):** accents and case; apostrophes and hyphens ("dont" finds "Don't", "x files" and "xfiles" both find "The X-Files"); words in any order ("word l" finds "The L Word"); middle matches only from 3 characters ("girl" finds "Supergirl", "gi" doesn't); every tier and their order; alphabetical order inside a tier; title matches above term-only matches; words split across title and term don't match; the matched term's kind and order; unknown term ids skipped; empty and punctuation-only queries.
- **Hidden reasons (`hidden.test.ts`):** each reason and their priority; `null` exactly for the shows `filterShows` returns, for the same catalogue, settings and marks, with `ratedOnly` both off and on; no region and no availability (no services reason).
- **TitleSearch (Testing Library):** hint, count, no matches, a hidden row's reason line, the term line, the watched check, Show more, `onPick` on a plain click and not on a modified one, `rowAction` rendering, and `noteFeature('search')` called once.
- **Search screen:** the route renders; the streaming notes for no region and no availability; Home's place kept across Search and Back, without a show to focus; the query survives a Back from a show; focus only when empty; the offline alert; the Shows tab goes home; the show page's back link says "Back to search" and goes back.
- **Router, server and service worker:** `/search` in the `parseRoute` and `routePath` tests, `AppShellTest` and `sw-routing.test.ts`.
- **Usage:** `search` accepted by `UsageInput` and counted in the admin report.
- **Phone layout check** (`docs/runbooks/phone-layout-check.md`) at 360px: the Search screen with a long title, a hidden reason and the keyboard up; the Home header with the new button.

## Left to the builder

- The exact CSS for rows and the reason line, using the design system's tokens and the existing `lw-app-` naming.
- Whether `TitleSearch` is split into a row component.
- The wording of the hint and no-matches lines, within the meaning above.
