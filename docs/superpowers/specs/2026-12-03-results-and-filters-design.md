# Results, Filter Sheet and Empty State

**Release:** 0.0.9
**Issues:** #7 (B1, the results list and returning-user home), #8 (B2, the filter sheet, and B3, nothing matches)
**Boards:** `docs/design/screens/b1-returning-user-home.png`, `b2-filter-sheet.png`, `b3-nothing-matches.png`, and the card details from `a5-your-list.png`
**Builds on:** the app shell and setup (0.0.6, `docs/superpowers/specs/2026-12-02-app-shell-and-setup-design.md`), the region default and the required service (0.0.8)

## Intent

Setup asks for a country, services, tropes, safety filters and stars. Then Home shows one summary line and no shows. A filter app that lists nothing is the biggest gap in the app, so this release builds the list itself: every show the person can stream on their services, filtered on the phone by the choices they made, with a sheet to change those choices and a helpful screen when nothing fits.

It comes before the backup screens (#12, now 0.0.10), because a person can live without Settings for a release but not without a list.

## Goals

- First-time users (at the end of setup) and returning users land on one screen, B1 "Your Shows".
- The list follows the filtering rules on #7 exactly, and runs entirely on the phone.
- The filter sheet (B2) edits the same saved settings as setup, and shows how many shows the new choices give before they're applied.
- When nothing matches (B3), the screen says what's filtering and offers only loosenings that would actually add shows.
- The filter engine, the sort and the suggestions have Vitest coverage.

## Non-goals

- Show detail (#9). Cards don't open anything yet.
- The Settings screen and backup (#12, 0.0.10), and the Settings nav item.
- Title search (Meilisearch, later).
- Rent and buy offers. They're in the data but never count.
- Dark mode.
- A5 "Your List" as its own screen. Mika folded it into B1 (2026-12-03).

## Anti-goals

- **The server learns a person's filters.** Filtering, counting and suggestions make no new request. Only `resources/js/app/data.ts` fetches, and CI's check stays as it is.
- **A safety filter loosens without the person choosing it.** Nothing changes the death switch, trigger level or Black-star switch except a direct tap by the person.
- **Suggestions that don't help.** A suggestion that adds no shows is never offered.
- **The list jumps under someone's finger.** New data from the service worker never re-sorts the list while the sheet is open.

## Constraints

- Everything in the 0.0.6 constraints still holds: 390x844 layout, a centred column up to `max-width: 30rem`, rem sizing, 44px touch targets, real `<button>` and `<a>` elements with accessible names, design-system components where one exists, status never by colour alone, no emoji, light mode only.
- No store schema change. `Settings` already has every field.
- No change to the router's routes, Laravel's routes or the service worker (all three would be needed for a new URL, and `sw*` is high risk in the gate).
- Tests on the host. Never `npm run build`; use `npm run build:assets`.

## Approaches

**Where the filter sheet lives** (Mika chose, 2026-12-03):
- **Over Home, with back closing it (chosen).** The sheet is an overlay on Home, like the restore sheet. Opening it adds a history entry for the same address, so the back gesture closes the sheet instead of leaving Home. Nothing in the router, Laravel or the service worker changes, and the list stays mounted behind the sheet. Reloading closes the sheet.
- **Its own `/filters` address.** Back works naturally and a reload keeps the sheet open, but it needs a Laravel route, router and redirect changes, a change to `sw-routing.js` (high risk), and a change to `App.tsx`, which blanks the screen on every address change while it re-reads the settings.

**How filtering runs** (my call, which Mika didn't object to):
- **A plain function over the whole catalogue, run on every change (chosen).** 2,296 shows take about a millisecond. Each suggestion is the same function run with one filter loosened.
- **Pre-built lookups per region and service.** Faster only at a scale we don't have, and they'd need rebuilding whenever the data changes.

## Design

### The filter engine

A pure module, `resources/js/app/results/filter.ts`, with no React and no I/O. It takes the catalogue, the availability file and a `Settings` value.

**Streaming (the services filter).**
- A show is on a service when availability's `shows[id][region]` has a provider under `flatrate`, `free` or `ads` whose `providers[p].service` is that service. `rent` and `buy` never count (`docs/api/app-catalogue-v1.md`).
- A show passes when it's on at least one of the picked services in the saved region.
- **Saved `services: 'all'`** (older devices; setup no longer saves it) means any service. *My call.*
- **No saved region, or one availability no longer has,** means no show passes. Home then shows the "Choose your country" state below. *My call.*

**Tropes.**
- Saved trope ids that the catalogue no longer has are ignored (as setup's `cleanTropes` does).
- **No included tropes means no include filter** (Mika, 2026-12-03).
- With included tropes, a show needs at least one of them.
- A show with any excluded trope is hidden.

**Queer death.** `hideQueerDeath` hides shows with `queer_death: true`.

**Trigger warnings.**
- `hide-high` hides `high`; `hide-med-high` hides `med` and `high`; `hide-any` hides `low`, `med` and `high`.
- A show with `trigger: null` is never hidden by this filter.

**Stars.**
- With `starsOnly` on, only shows whose `star` is one of `starTiers` pass.
- `anti` shows are hidden unless `showAnti` is on. With `showAnti` on they pass, even with `starsOnly` on, since the person has opted into them by name. *My call.*
- Unstarred shows pass unless `starsOnly` is on or another filter hides them.
- `starsOnly` with an empty `starTiers` (the store allows it; setup and the sheet don't) passes only `anti` shows when `showAnti` is on, and nothing otherwise.

**The engine's output** for each passing show: the show, plus the picked services it streams on, in the order of the region's own `services` list, then any others by name.

### The sort

0.5.0 makes this one of four orders, below. What follows is "best match".

By `lwtv_score`, highest first. Shows with no score come last. Ties go by title, compared with `Intl.Collator` (base sensitivity, numeric), then by id so the order is stable. *My proposal, which Mika didn't object to.* The live data has only 93 distinct scores, so the title tiebreak matters.

### B1, "Your Shows"

Top to bottom:

1. **Header.** The toaster logo, then "Your Shows" as the `h1`. Under it: the country's name, then " · ", then the picked services' names in the region's order. More than three are shown as the first three and "+N more". `'all'` shows as "All services".
2. **The new-version `Alert`** from 0.0.6, when a worker is waiting. **The install button** from 0.0.6 sits here too, when there is one.
3. **The chip row,** scrolling sideways:
   - First, the **Filters** button (pink, with the sliders icon). It opens the sheet.
   - Then one chip per active filter:
     - included tropes ("✓ Law enforcement"), then excluded tropes ("✕ Sex workers"), each by name;
     - the trigger level ("Hiding High", "Hiding Medium and High", "Hiding any warning");
     - stars ("Gold and Silver only", or "Starred only" when all three are picked);
     - "Showing Black stars" when `showAnti` is on.
   - The death switch has no chip, since it's on screen below. (0.5.0: it lives in the Hiding line, below.)
   - **Tapping a chip opens the sheet** (Mika, 2026-12-03). Chips never remove a filter, so a stray tap can't loosen a safety filter. Each chip is a `<button>` named by its text plus ", open filters", and focus returns to it when the sheet closes.
4. **The death switch** (0.5.0 moves it into the Hiding line, below), "Hide shows where a queer character dies", using the existing `Switch`. A tap saves at once with `saveSettings()`.
5. **A count line,** for example "1,204 shows", in a polite `aria-live` region so a screen reader hears it change. When the data came from the cache, a small note follows: "Showing the last saved list." (0.0.6's "Later" asked for this.)
6. **The grid:** two columns of compact cards.
   - The first 40 cards render. A "Show more" button adds 40 at a time. *My call:* 1,400 cards at once is a lot of DOM for an older iPhone.
   - When nothing matches, the grid is replaced by B3 (below).
7. **The bottom nav.**

**The card** (B1's compact card plus A5's year and format line; Mika confirmed it on 2026-12-03):
- #7's criteria ask for a trope badge and the `ScoreMeter` bar, as A5 draws them. Both are dropped to fit B1's two columns, and the PR says so next to the three-item nav. #7's "Has at least one of" / "Hiding" summary is covered by the chip row.
- **The title** in the design system `Card`'s title bar.
- **The year and format,** for example "2019 · TV Show". The format is the term's name as the catalogue gives it, using the first format if a show ever has more than one (today every show has exactly one). The year is left out when `year_start` is null. *My call.* The board's "Series" isn't in the data.
- **The service and star,** for example "Netflix · Gold star":
  - The service is the first of the person's services the show is on, by the order above, plus " +1" (or +N) when there are more.
  - The star is "Gold star", "Silver star", "Bronze star", "Black star" or "No star".
- **The score,** "84 / 100", or "N/A" when `lwtv_score` is null.
- **The warning:** "Low warning", "Medium warning", "High warning" or "No warning listed".
- Every status is written out in words, never shown by colour alone.
- The card is an `<article>` with no link until #9. *My call.*

**The bottom nav** (*my proposal, which Mika didn't object to*):
- Three items: **Shows** (the current page, `aria-current="page"`), **Filters** (a button that opens the sheet) and **Region** (a link to `/setup/1`).
- Settings is left out until #12 ships in 0.0.10. Issues #7 and #8 ask for four items, so the PR says this is deliberate.
- The nav is fixed to the bottom, with the safe-area inset on iPhones.

**Region from the nav.** When `setupComplete` is true, step 1's button reads "Save" and goes back to Shows, instead of "Continue" to step 2. During setup it's unchanged. *My call:* a returning person who only wants a new service shouldn't walk through tropes, safety and stars again, since the sheet covers those.

**Choose your country.** If the saved region is missing or gone from availability, the list area shows "Choose your country to see shows." with a button to `/setup/1`. *My call.*

**Data.** Home loads the catalogue and availability together.
- Offline with nothing cached, it shows the 0.0.6 offline `Alert` text, adapted: "You're offline, and the show list hasn't downloaded yet. Connect once to see your shows."
- When the worker posts `data-updated`, Home reloads that file. If the sheet is open, the reload waits until it closes.

**What goes.** The placeholder Home (`summarise()` and "Change my choices") is removed. The Region nav item replaces "Change my choices".

### B2, the filter sheet

The sheet opens over Home from the Filters chip or the Filters nav item. It works on a **draft** copy of the saved settings.

- **Top:** "Filters" as the dialog's heading, a **Reset** link-button and a **Close** (✕) button with the accessible name "Close filters".
- **The death switch,** as on Home. (0.5.0: the Hide group, below.)
- **Trigger warnings:** a segmented control of four radios: "Show all", "Hide High", "Hide Med+" and "Hide any". The full names are the accessible names ("Hide Medium and High warnings"). Under it is one line for the chosen level, for example "Hiding shows with High warnings. Unrated shows always appear."
- **Stars:**
  - the "Only show starred shows" switch;
  - Gold, Silver and Bronze toggle chips (`aria-pressed`), each with its star, dimmed and `aria-disabled` while the switch is off;
  - the "Show Black-star shows" switch, disabled with "None right now" when no show has `anti`, as in setup.
  - With the switch on and no tier picked, the apply button is disabled with the setup hint "Pick at least one star, or turn this off."
- **Tropes:** "Tap to cycle: Any, Include (must have one), Exclude." Then all 38 tropes as chips.
  - Each tap cycles Any, Include, Exclude, back to Any. Include shows "✓", Exclude shows "✕", and Any shows neither.
  - Each chip is a `<button>` whose accessible name gives the state, for example "Law enforcement, included".
  - **The order:** included, then excluded, then the rest, each by name. The order is fixed when the sheet opens, so chips don't jump while the person taps. *My call.*
- **The apply button,** fixed at the bottom: "Show 1,204 Shows", counted live from the draft ("Show 1 Show", and "Show 0 Shows" when nothing fits). It saves the draft with one `saveSettings()` call and closes the sheet.
- **Reset** sets the draft to the defaults, keeping region and services (the same fields as the store's `resetFilters()`). It saves nothing until the apply button.
- **Closing without applying** (✕, Escape, the back gesture or tapping the dimmed backdrop) discards the draft. *My call:* ✕ reads as cancel, and the apply button shows the count the person is agreeing to.
- **Focus:** on open, focus goes to the heading. Tab stays inside the sheet. On close, focus returns to the button that opened it.
- **History:** opening pushes `history.pushState({ sheet: 'filters' }, '', location.pathname)`. A `popstate` that lands on an entry without that state closes the sheet. Closing from a button calls `history.back()`, so the extra entry never piles up. On Home's first render, a leftover `{ sheet: 'filters' }` state (from a reload with the sheet open) is replaced with `null`. The address never changes, so `App.tsx` doesn't re-read the settings and Home stays mounted.

### B3, nothing matches

This replaces the grid when the engine returns no shows. The header, chip row, death switch and nav stay.

- **The search icon in a pink circle,** then "No shows match yet" as an `h2`.
- **The text, by what's filtering** (*my proposal, which Mika didn't object to*):
  - **With included tropes:** B3's text, "A show needs **at least one** of your included tropes, and every other filter has to fit too. Loosen one and your list will grow."
  - **Without them:** "No show on your services fits every filter you've set. Loosen one and your list will grow."
  - **When the services themselves have no shows** in the region before any other filter: "We don't know of any shows on your services in Canada yet. Try adding another service." Only the services suggestion is offered then.
- **Suggestions:** up to three buttons, styled as in B3, each adding shows in one tap. The phone works them out by running the engine with each loosening and keeping only those that add shows. The candidates:
  - **"Add more streaming services"** (shown when some show in the region passes every other filter on a service the person hasn't picked). It goes to `/setup/1`.
  - **The trigger level,** loosened to the nearest level that adds shows: "Hide only Medium and High warnings", "Hide only High warnings" or "Show all warnings".
  - **Stars:** "Include Silver and Bronze stars" (naming the missing tiers) when that adds shows, otherwise "Show shows without a star", which turns `starsOnly` off.
  - **"Clear included tropes."**
  - **"Stop excluding Sex workers",** one per excluded trope that adds shows.
  - **The death switch and the Black-star switch are never suggested** (Mika, 2026-12-03). The death switch is on screen already, and a button to turn it off reads as a nudge. The trigger level stays a suggestion because B3 draws it.
  - **Ranking:** by how many shows each would add, most first, then in the order above. Each button saves its change at once with `saveSettings()`. *My call:* the board shows no counts on the buttons, so none are shown.
- **"Reset all filters"** link-button: calls the store's `resetFilters()`. It's always shown.

### Where the code goes

- `resources/js/app/results/filter.ts`: the engine, the sort and the suggestions, all pure.
- `resources/js/app/results/labels.ts`: the chip, card and trigger strings, pure.
- `resources/js/app/screens/Home.tsx`: B1 and B3.
- `resources/js/app/results/FilterSheet.tsx`, `ShowCard.tsx`, `ChipRow.tsx`, `BottomNav.tsx` and `NothingMatches.tsx`.
- `resources/js/app/setup/Region.tsx`: the "Save" mode.
- New styles go in `app.css`, built from the design tokens.

The exact split is left to the builder.

## Testing

- **The engine** (`filter.test.ts`), one test per rule at least:
  - flatrate, free and ads count, rent and buy don't, a provider on an unpicked service doesn't, another region's offers don't, and `'all'`;
  - no includes means no include filter; at least one of several includes; exclude beats include; unknown trope ids are ignored;
  - the death switch;
  - each trigger level, and `null` never hidden;
  - `starsOnly` with tiers, `anti` with and without `showAnti`, `anti` with `starsOnly`, and an empty `starTiers`;
  - the matching services' order.
- **The sort:** score order, null last, title ties with a numeric title, and the id tiebreak.
- **The suggestions:** each candidate offered only when it adds shows, the nearest trigger level, the ranking, the cap of three, the "no shows on your services" case, and death and Black-star never suggested.
- **The labels:** the chip strings, the card's service "+N", and the header's "+N more".
- **Components** (jsdom):
  - Home renders the count and the cards in order, and "Show more";
  - the death switch saves;
  - the sheet's draft isn't saved on close, but is on apply;
  - the live count;
  - the back gesture closes the sheet;
  - Reset;
  - the tier hint;
  - B3's text in each case, and that a suggestion saves its patch;
  - the nav's three items and `aria-current`;
  - Region's "Save" mode returns to Shows.
- **Privacy:** the existing check that only `data.ts` fetches, plus `scripts/check-built-urls.mjs` on the build.
- **Before the PR:** `npm test`, `npm run typecheck`, `npm run build:assets` and `node scripts/check-built-urls.mjs`.

## 0.5.0: hide switches and sort order

**Issues:** #129 (hide watched and rated shows), #131 (sort order). Wording and interaction approved by Mika, 2026-12-09.

### Settings

- `hideWatched` and `hideLowRated`, both off by default. Low means a rating of Hate, Dislike or Meh: the Meh face's value or lower, from `rating/faces.tsx`.
- `sort` replaces 0.3.0's `onAirFirst`: `'best'`, `'on-air'` (the default, as `onAirFirst` was on), `'newest'` or `'oldest'`.
- Older settings load as their old order, the same way 0.4.0 loaded records with no genres. A record or backup with no `sort` reads `onAirFirst`: on, or missing, becomes `'on-air'`; off becomes `'best'`. `onAirFirst` is then dropped, like any unknown key. A missing hide switch loads off.
- Reset and "Reset all filters" put all three back to default, like every other filter.

### Privacy

The watched list and ratings never leave the device. Home reads them once per visit (the same read 0.5.0's watched marks use) and the engine filters with them on the phone. Nothing about them is added to any request.

### The engine

- `passesFilters` and `filterShows` take the device's marks. `hideWatched` hides a watched show; `hideLowRated` hides a show rated Meh or lower. A show rated Like or Love stays.
- Without the marks (still being read), nothing is hidden for them. So the list doesn't flash shows it's about to hide, Home holds the count and the cards until the marks are read, but only while one of the two switches is on. A failed read is reported and then counts as no marks.
- **Sort:**
  - best match: as above.
  - on air first: every on-air show first, then best match inside each group (0.3.0's order).
  - newest show first, and oldest show first: by `year_start`. Shows with no `year_start` go last, either way. Ties go by best match.
- "Recently added" is #160 (0.6.0): the catalogue has no added date yet.

### Home: the Hiding line

- The death switch on Home is replaced by one line, "**Hiding:** Nothing", in a box below the summary. When something is hidden it names it: "Hiding: Shows I've watched, shows I rated Meh or lower, queer character deaths", in that order, with only the first word capitalized.
- The whole line is a button (`aria-expanded`, `aria-controls`) with a chevron at the end, down when closed and up when open. We use a chevron, not the sketch's ✕, because ✕ means "remove" on the chips. Tapping it slides the three switches open under the line:
  - "Hide shows I've watched"
  - "Hide shows I rated Meh or lower", with "Hate, Dislike or Meh" under it
  - "Hide shows where a queer character dies"
- Each switch saves at once, as the death switch did. Tapping the line again tucks the switches away.
- The A5 summary box no longer has a "Hiding:" line. Excluded genres and tropes and the trigger level already have chips, so the summary keeps only "Genre is one of" and "Has at least one of".
- The three switches get no chips: the Hiding line names them.

### The sheet

- **List order:** four radio rows, "Best match", "Best match, on air first", "Newest show first" and "Oldest show first". Under the two year orders: "Shows with no year come last."
- **Hide:** a group with the same three switches, where the death switch was. The Apply count uses the device's marks.

### B3

- "Show shows I've watched" and "Show shows I rated Meh or lower" are suggestions like any other loosening, when turning the switch off brings shows back. They're the person's own marks, not a safety filter.
- The death switch is still never suggested. Its text now says: Open "Hiding" above and turn off "Hide shows where a queer character dies" to see them.

## 1.0.0: only shows I've rated

**Issue:** #192. Decided with Mika, 2026-12-21: a filter on the list, not its own screen; newest rating first; ratings only, not watched-but-unrated; no "not sent yet" mark for ratings still in the send queue.

### Settings

- `ratedOnly`, off by default. A record or backup from before 1.0.0 has no key and loads off. Reset and "Reset all filters" turn it off.

### The engine

- With `ratedOnly` on, `filterShows` returns `ratedShows`: every catalogue show this device has rated, whatever region, services, terms, triggers, stars or hide switches say. A rating for a show the catalogue no longer has is skipped.
- Order: newest `ratedAt` first, then title, then id. The saved `sort` is kept, not changed, and applies again once the switch is off.
- Services are still worked out for each card. A rated show that streams nowhere the person picked stays in the list, with no service line.
- Marks carry each rating's face and time (`marks.ratings`), read in the same single read as the watched list. Nothing new leaves the device.

### Home

- The chip row holds one chip, "Only shows I've rated", with a remove button. The other filters' chips, the summary and the Hiding line are hidden while it's on, since none of them is filtering. In their place: "Showing every show you've rated, newest rating first. Your other filters are paused."
- "Choose your country" isn't shown: rated shows list with no region.
- Each card adds "Your rating: <word>" with the rating's face, like the rate sheet.
- Nothing rated yet: "You haven't rated any shows yet. Mark a show as watched, then rate it from its page." and a "Show all your shows" button that turns the switch off. B3's suggestions don't apply here.

### The sheet

- A "Your ratings" group under Genres and Tropes, with the switch and its help line. While the draft has it on, List order's choices are disabled with "Newest rating first while "Only shows I've rated" is on." The other groups stay editable: they're what comes back when it's off.

## Left to the builder

- The file split under `resources/js/app/results/`.
- How the chip row scrolls and how the sheet animates, within the design system.
- The sliders, globe and TV nav icons, as inline SVG with `aria-hidden`.

## Later

- #9 makes each card open show detail.
- #12 adds Settings to the nav (0.0.10).
- The "rent or buy" view, using the `rent` and `buy` offers.
