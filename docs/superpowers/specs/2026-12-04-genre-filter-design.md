# Genre Filter

**Release:** 0.4.0 ([milestone](https://github.com/LezWatch/pwa/milestone/11))
**Builds on:** results and filters (0.0.9, `2026-12-03-results-and-filters-design.md`), the 0.1.0 filter summary and chips (#7), and 0.3.0's "Show on-air first" switch (`origin/release/0.3.0`, PR #109)
**Mockups:** picked in brainstorming on 2026-12-04, main page "B" with sub-page "1" (described below; there is no design board yet)

## Intent

People can filter by tropes but not by genre, even though every show already carries its genres. LezWatch.TV has 42 genres in use, about the same as its 38 tropes. Genres answer the first question most people have ("I want a comedy"), so they deserve the same weight as tropes: the same Any / Include / Exclude choice, a step in setup, and a place in the filter sheet.

Two lists of about 40 terms each won't fit in today's one-page filter sheet, which already scrolls. So the sheet splits into a main page and two sub-pages, one for genres and one for tropes.

## What's already there

Nothing on the server side changes. Genres arrive at the phone today:

- **WordPress** sends `genres` (from `lez_genres`) on each show and `terms.genres` as a dictionary, in `/wp-json/lwtv/v2/app/catalogue` (`class-app-show-record.php` in lwtv-underscores).
- **The contract** (`docs/api/app-catalogue-v1.md`) has had `genres` since v1. No schema change.
- **Laravel** stores and serves them (`ShowRows::LISTS`, `Show` casts, `AppCatalogueContract::TERM_FIELDS`, `SnapshotBody`).
- **The phone** types them (`Show.genres`, `Catalogue.terms.genres` in `resources/js/app/types.ts`), but nothing reads them yet.

## Goals

- A genre filter that works exactly like the trope filter: each genre is Any, Include or Exclude.
- Setup gets a Genres step **before** Tropes. Setup goes from four steps to five.
- The filter sheet has a main page with large Genres and Tropes buttons at the top, and the switches below. Each button opens a sub-page.
- One shared list component for picking terms, used by both setup steps and both sub-pages.
- Home's chips, filter summary and "nothing matches" suggestions cover genres the way they cover tropes.
- People who already finished setup, and their backups, keep working with no change in what they see on Home.

## Non-goals

- Genres on show cards or on the show detail screen.
- Grouping genres (for example "Comedy" with "Dark Comedy" and "Dramedy"), or a curated order. The dictionary is sorted by name. If grouping is wanted later, WordPress can add an optional field without a schema bump.
- Filters for formats, countries or stations. These would fit the same sub-page pattern later, but they aren't part of this release.
- Sending existing users back through setup to pick genres. They find genres in the filter sheet.
- A design board in `docs/design/screens/`. The mockups decided the layout. The phone layout check (below) records what was built.

## Anti-goals

- **The server learns a person's filters.** Genre filtering runs on the phone, like everything else. Only `resources/js/app/data.ts` fetches.
- **Back throws away choices.** Back from a sub-page goes to the main page with the draft kept. It never closes the whole sheet.
- **An update breaks someone's settings or backups.** A saved record or backup with no `genres` key loads as "no genres picked". It never fails with "Invalid setting".
- **Picks get lost or move while someone is tapping.** Rows don't re-sort while a list is on screen.

## Constraints

Everything in the 0.0.9 spec still holds: 390x844 layout, a centred column up to `max-width: 30rem`, rem sizing, 44px touch targets, real `<button>` elements with accessible names, design-system components where one exists, state never shown by colour alone, no emoji, light mode only.

## Approaches

Three ways to build the sub-pages were considered:

1. **Pages inside the same sheet (picked).** The sheet keeps one draft and switches between the main page and a sub-page. Opening a sub-page pushes a history entry, like opening the sheet does now, so Back goes up one level. No new routes, and no Laravel or service-worker changes.
2. **Real addresses** such as `/filters/genres`. Linkable, and Back works for free. But the sheet is an overlay on Home, not a route. This would need a new route in Laravel and the service worker, and the unsaved draft would have to live outside the sheet. Too much new machinery for pages nobody needs to link to.
3. **A second sheet over the first.** Simple, but two handles, two close buttons and two focus traps, which is confusing for screen readers.

Mika picked 1 on 2026-12-04.

## The design

### Settings

- New field: `genres: Record<number, 'include' | 'exclude'>`. A term id with no entry means Any. It is the same shape as `tropes`.
- `defaultSettings()` sets `genres: {}`.
- `validateSettings` checks `genres` the same way as `tropes`. A missing key loads as `{}`, following 0.3.0's pattern for `onAirFirst`, so older records and backups still load. `schema` stays 1, and so does the backup format.
- `resetFilters()` and the sheet's Reset clear `genres` along with everything else.

### Filtering

Genres and tropes are checked separately, with the same rule:

- If any genres are included, a show needs at least one of them.
- A show with any excluded genre is hidden.
- The same goes for tropes. A show has to pass both checks. Picking Comedy and the trope "Coming out stories" means "a comedy that also has that trope".
- Ids that are no longer in `terms.genres` are ignored, like tropes. On save, they're cleaned out with the same helper as tropes.

Generalize where it makes sense: `cleanTropes`/`tropeList` in `setup/logic.ts` become term-generic helpers (for example `cleanTerms(saved, dictionary)` and `termList(dictionary)`), with tropes and genres both calling them.

### Setup: five steps

| Step | Screen | Change |
|------|--------|--------|
| 1 | Region and services | Unchanged, except Continue goes to step 2 as now. |
| 2 | **Genres (new)** | "Choose your genres", with the same intro pattern as tropes. |
| 3 | Tropes | Was step 2. |
| 4 | Safety filters | Was step 3. |
| 5 | Show stars | Was step 4. Finishing setup works as it does now. |

- `/setup/1` to `/setup/5`. The router, `Setup`, `SetupLayout` and `Progress` take `1 | 2 | 3 | 4 | 5`, and Progress reads "Step N of 5".
- The redirects stay the same: unfinished setup goes to step 1, and steps after 1 need a region.
- A phone updated in the middle of setup may land on a step it already did, or skip one. That's acceptable: every step can be revisited, and the filter sheet covers anything missed.
- The genres intro copies the trope one: "**Include** means a show must have at least one of your included genres. **Exclude** hides any show that has it. Leave the rest as Any." The footer reads "N included · N excluded".

### The shared term list

One component, used in four places: setup steps 2 and 3, and the two sub-pages. It takes the dictionary, the current choices, a noun ("genres" or "tropes") and an `onChange`. It renders:

- A search field ("Search genres") that ignores case and accents (the existing `matchesSearch`).
- One row per term: the name and the existing `TriState` control (Any / Include / Exclude), as on today's A2.
- Order: included first, then excluded, then the rest, each by name. The order is set each time the list appears (each setup visit, each time a sub-page opens) and doesn't change while it's on screen. *(Builder's call: per opening, so picks made last time are at the top next time.)*
- The first 8 rows, then "Show all genres" (as setup does now). While searching, every match shows.

The old chip cloud in the filter sheet, and its `nextTrope` cycling, go away.

### Filter sheet: main page

Top to bottom, under the existing handle, title, Reset and close button:

1. **Genres** button, then **Tropes** button. Large, full-width buttons, each with its name, a summary line ("Any", "2 included", "2 included · 1 excluded", "1 excluded") and a chevron. The accessible name includes the summary, for example "Genres, 2 included, 1 excluded".
2. The "List order" group from 0.3.0 ("Show on-air first").
3. "Hide shows where a queer character dies".
4. Trigger warnings.
5. Stars, including the Black-star switch.

"Show N Shows" stays pinned at the bottom, with the live count, as now.

### Filter sheet: sub-pages

- **Header:** a "Filters" back button with a left chevron, the title ("Genres" or "Tropes"), and "Clear", which sets every term in that list back to Any in the draft. The handle stays at the top.
- **Body:** the shared term list.
- **Footer:** the same "Show N Shows" button, with the count updating as you pick. Applying from a sub-page saves the whole draft and closes the sheet, as it does from the main page.

### Navigation and history

There is one draft for the whole time the sheet is open. Moving between pages never resets it.

| Action | On the main page | On a sub-page |
|--------|------------------|---------------|
| Tap Genres or Tropes | Push `{ sheet: 'filters', page: 'genres' }` (or `'tropes'`) and show the sub-page | — |
| Back (browser, gesture, or the "Filters" button) | Close the sheet, discard the draft (as now) | Go back to the main page, draft kept |
| Escape | Close the sheet | Back to the main page |
| ✕, tap outside, or drag the handle down | Close the sheet, discard the draft | Close the sheet, discard the draft. Both entries are popped, so Back afterwards doesn't reopen the sheet. |
| Show N Shows | Save and close | Save and close, both entries popped |

- Focus: opening a sub-page moves focus to its title. Going back moves focus to the button that opened it. Closing the sheet returns focus to whatever opened the sheet, as now.
- Each page has its own scroll position. The main page's position is kept when coming back to it.
- Home's existing clean-up (a reload or a stale entry left by Back then Forward) has to treat sub-page entries the same way as the sheet entry, so a reload never opens the app with a dead history entry.
- Data updates are still held while the sheet is open, on any page.
- Forward into a sub-page entry isn't a way in. The sheet follows only the entries it pushed itself. Forward onto a stale sub-page entry is cleared the same way Home clears a stale sheet entry now. *(Builder's call.)*
- The dialog's `aria-labelledby` points at the current page's title, so a screen reader announces "Genres" on the sub-page. *(Builder's call.)*

### Home: chips, summary and nothing matches

- **Chips:** one chip per included or excluded genre, the same way as tropes (✓ or ✕, the name, a remove button, `key: genre-{id}`). Genre chips come before trope chips. Tapping a chip opens the sheet on the main page.
- **Summary:** included genres get their own line, so it's clear that genre and trope are separate requirements. Builder's call, for Mika to confirm in review: "**Genre is one of:** Comedy, Drama", with the trope line keeping "**Has at least one of:**". Excluded genres join the existing "**Hiding:**" line.
- **Nothing matches:** suggestions add "Clear included genres" and "Stop excluding {genre}", working the same way as the trope ones and only offered when they add shows. The `'tropes'` reason becomes one that covers both. Its text names whichever lists have includes: "at least one of your included genres", "tropes", or "genres and tropes".

### Tests

Vitest, next to the code it covers:

- Settings: `genres` validated like `tropes`, a missing key gives `{}`, and a 0.3.0 backup with no `genres` imports.
- Filtering: genre include and exclude alone; genre and trope together (both must pass); ids missing from the dictionary are ignored.
- The term list: search, picks-first order fixed on mount, "Show all".
- Setup: five steps, the new step order, "Step N of 5".
- Filter sheet: the main-page summaries, opening each sub-page, Back and Escape return to the main page with the draft kept, ✕ and drag from a sub-page close the sheet with no leftover history entry, applying from a sub-page, Clear, and Reset clearing genres.
- Labels and suggestions: genre chips, the summary lines, and the genre suggestions.

### Docs

- `docs/runbooks/phone-layout-check.md`: add the main page and both sub-pages, at 390x844. Check that the Genres and Tropes buttons are visible without scrolling, and that Back on a sub-page returns to the main page. Save screenshots under `docs/design/checks/0.4.0/`.
- `tests/Fixtures/app/catalogue.json` already has genres. Add enough to the fixture that Include and Exclude both change the count.
- Roadmap (`docs/plans/2026-11-25-app-roadmap.md`): a 0.4.0 entry.

## Left to the builder

- Component names and file layout.
- How the sheet switches pages (a slide, or no animation). Respect `prefers-reduced-motion`.
- Whether the term list gets a design-system component or stays app-only.
- The exact wording of "Clear" and the summary lines, within the patterns above.

## Issues, in build order

- [ ] #113 Genres: the setting and the filter rule
- [ ] #114 Shared term list for genres and tropes
- [ ] #115 Setup: add a Genres step before Tropes
- [ ] #116 Filter sheet: main page with Genres and Tropes sub-pages
- [ ] #117 Home: genre chips, summary and suggestions (can run alongside #114 to #116)
- [ ] #118 0.4.0 docs: phone check, fixture, roadmap, spec


## As built

Built in PRs #142 (#113), #143 (#117), #144 (#114, #115) and #145 (#116), merged into `release/0.4.0` on 2026-12-07, with #118 for the docs. The design above is kept as it was agreed. Where the build differs from it:

**The server did change, for `/setup/5`** (PR #144). The design says nothing server-side changes, but without a change a reload on the last setup step 404s. So:
- `routes/web.php` accepts `5` as a setup step.
- `SHELL_ROUTE` in `resources/js/sw-routing.js` is `setup\/[1-5]`.

These are risk-gate paths, so PR #144 needed `human-reviewed`. The API contract is unchanged.

**The filter sheet's builder's calls** (PR #145):
- **Animation:** a 0.2s slide with a fade, in from the right going into a sub-page and from the left coming back. Nothing slides when the sheet first opens, and `prefers-reduced-motion: reduce` turns it off.
- **Sub-page height:** sub-pages take the sheet's full height (`90dvh`), so a short list doesn't make the top of the sheet drop.
- **✕ on sub-pages:** the sub-page header has the close button as well as the "Filters" back button, since the navigation table has ✕ close the sheet from a sub-page.
- **Forward:** Forward onto a sub-page entry while the main page is open (after Back from a sub-page) does nothing. The sheet steps back off that entry, because an earlier opening of the sub-page pushed it.
- **Clear:** the button reads "Clear". Its accessible name is "Clear genres" or "Clear tropes".

**Summary and "nothing matches" wording** (PR #143):
- Included genres get their own first line, "**Genre is one of:** Comedy, Drama". The trope line keeps "**Has at least one of:**".
- Excluded genres join "**Hiding:**", ahead of excluded tropes.
- With includes in both lists, "nothing matches" reads "… at least one of your included genres and one of your included tropes, …", not "genres and tropes", because a show has to match both lists, not either one.
- The `'tropes'` empty reason is now `'included'`, with `Empty.included` (`'genres' | 'tropes' | 'both'`) saying which lists have includes. When suggestions add the same number of shows, genre ones come first.
- PR #143 offered this wording for Mika to confirm in review. It merged with no change.

**Smaller things:**
- The shared term list is app-only: `resources/js/app/ui/TermList.tsx`, with the order from `picksFirst` in `setup/logic.ts`. Setup's Genres and Tropes steps share `setup/TermStep.tsx`.
- The fixture had one genre on every show. #118 added Comedy and Crime, so Include and Exclude both change the count.
- The 390x844 phone check is in `docs/runbooks/phone-layout-check.md`, with screenshots in `docs/design/checks/0.4.0/`.
