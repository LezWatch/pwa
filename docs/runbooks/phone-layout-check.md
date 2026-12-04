# Phone layout check (390x844)

Every screen has to work on a 390x844 phone. Run this check before a release, and whenever the filter sheet (B2) or the empty state (B3) changes. It needs no Laravel and no Docker, so it won't touch running containers.

## Start the app with fixture data

```bash
npm run preview:fixtures
```

This serves the app at http://localhost:5199/, with `tests/Fixtures/app/catalogue.json` and `availability.json` as `/api/shows` and `/api/availability`. There is no service worker, so nothing is cached between runs. The config is `vite.fixtures.config.mjs`.

Open it in a browser with the viewport set to 390x844 (device mode in Chrome DevTools, or the built-in browser's viewport setting). On a first visit, go through setup: pick United States and any services.

## B2: the filter sheet

Open Filters from the chip row.

- [ ] The handle, "Filters", Reset and the close button are all visible at the top.
- [ ] Scroll the sheet body to the end. The top row and "Show N Shows" stay in place, and only the body moves.
- [ ] "Show N Shows" spans the sheet and is at least 44px tall.
- [ ] Nothing scrolls sideways.
- [ ] Change a filter, then drag the handle down. The sheet closes, the list is unchanged, and focus is back on Filters.
- [ ] A short drag on the handle snaps the sheet back and leaves it open.

## B3: nothing matches

In the sheet, pick "Hide any", turn on "Only show starred shows" with only Gold picked, include "Sex workers", then apply. The count reads "0 shows".

- [ ] "No shows match yet", its text, the suggestion and "Reset all filters" all fit above the bottom nav.
- [ ] Nothing scrolls sideways.
- [ ] Every button is at least 44px tall.

## Compare with the design

Compare against `docs/design/screens/b2-filter-sheet.png` and `b3-nothing-matches.png`. The screenshots from the last check are in `docs/design/checks/`. Replace them when the layout changes on purpose.

Known differences, left as they are (as of 0.1.0):

- B2: the switch rows have no box around them, and the selected trigger segment has a pink outline.
- B3: Home also shows the filter summary, the death switch and the "0 shows" count above the empty state, and each filter chip has its own remove button. These came in after the design was drawn.
