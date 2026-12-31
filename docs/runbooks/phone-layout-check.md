# Phone layout check (390x844)

Every screen has to work on a 390x844 phone. Run this check before a release, and whenever the setup term steps, the filter sheet (B2) and its sub-pages, or the empty state (B3) change. It needs no Laravel and no Docker, so it won't touch running containers.

## Start the app with fixture data

```bash
npm run preview:fixtures
```

This serves the app at http://localhost:5199/, with `tests/Fixtures/app/catalogue.json` and `availability.json` as `/api/shows` and `/api/availability`. There is no service worker, so nothing is cached between runs. The config is `vite.fixtures.config.mjs`.

Open it in a browser with the viewport set to 390x844 (device mode in Chrome DevTools, or the built-in browser's viewport setting). On a first visit, go through setup: pick United States and any services, then check the Genres step below on the way through.

## Setup step 2: Genres

Setup has six steps since 1.1.0. Genres is step 2, before Tropes, and Shows you've loved is step 4, after Tropes. After setup is finished, open http://localhost:5199/setup/2 to see it again.

- [ ] It reads "Step 2 of 6" and "Choose your genres", with an intro that opens "Optional. Pick nothing to see every genre." and ends "Change these any time in Filters."
- [ ] With nothing picked, the footer reads "Showing every genre" and the button "Continue with every genre", each on one line at 360 wide.
- [ ] Each genre row has the Any / Include / Exclude control, and nothing scrolls sideways.
- [ ] Pick a genre. The footer reads "N included · N excluded" and the button "Continue". Come back to the step: the picks are listed first.
- [ ] Continue is at least 44px tall and goes to "Step 3 of 6", "Choose your tropes".

## Setup step 4: Shows you've loved

Go on from Tropes, or open http://localhost:5199/setup/4. After setup it's also the "Shows you've loved" row in Settings. Check it at 360 wide as well as 390.

- [ ] It reads "Step 4 of 6" and "Shows you've loved", with the search box, then "Shows We Love" and its rows.
- [ ] Each row's thumbs-up is at least 44px square and stays beside the title, even for a long title. Nothing scrolls sideways.
- [ ] Tap a thumbs-up, then a row's title. Both turn pink, and the footer reads "2 liked" with "Pick 3 or more for better suggestions." under it. The button reads "Continue" (it was "Skip for now").
- [ ] A show you've rated reads "Rated" in place of the thumbs-up.
- [ ] Type a title with the keyboard up. The results and their thumbs-ups are reachable, and Continue is still there below them.
- [ ] From Settings: no progress bar, and "Done" goes back to Settings, where the row reads "N liked".

## B2: the filter sheet

Open Filters from the chip row.

- [ ] The handle, "Filters", Reset and the close button are all visible at the top.
- [ ] The Genres and Tropes buttons are the first two rows, each with its summary ("Any", "1 included · 1 excluded") and a chevron. Both are visible without scrolling.
- [ ] Scroll the sheet body to the end. The top row and "Show N Shows" stay in place, and only the body moves.
- [ ] "Show N Shows" spans the sheet and is at least 44px tall.
- [ ] Nothing scrolls sideways.
- [ ] Change a filter, then drag the handle down. The sheet closes, the list is unchanged, and focus is back on Filters.
- [ ] A short drag on the handle snaps the sheet back and leaves it open.

## B2: the Genres and Tropes sub-pages

Open Filters, then Genres. The fixture has three genres: Comedy, Crime and Drama.

- [ ] The header has "Filters" with a left chevron, the title, Clear and the close button. "Show N Shows" stays pinned at the bottom.
- [ ] The search field and every row fit the width, and nothing scrolls sideways.
- [ ] Include Comedy, then Exclude Drama. The count in "Show N Shows" changes each time, and the rows don't move.
- [ ] Press the browser's Back. The main page comes back with the draft kept: Genres reads "1 included · 1 excluded", the count is the same, and focus is on the Genres button.
- [ ] Open Tropes and include one. Tap "Filters". The main page comes back the same way, with Tropes reading "1 included".
- [ ] Open a sub-page again and tap the close button. The sheet closes, the list is unchanged, and Back doesn't reopen it.
- [ ] Open a sub-page, pick a genre and tap "Show N Shows". The sheet closes, and Home shows the genre chip and "Genre is one of:" in the summary.

## B3: nothing matches

In the sheet, pick "Hide any", turn on "Only show starred shows" with only Gold picked, open Tropes and include "Sex workers", then apply. The count reads "0 shows".

- [ ] "No shows match yet", its text, the suggestion and "Reset all filters" all fit above the bottom nav.
- [ ] Nothing scrolls sideways.
- [ ] Every button is at least 44px tall.

## 1.0.0: only shows I've rated

Mark two or three shows as watched and rate them, one of them on a service you didn't pick. Then turn on "Only shows I've rated" in Filters.

- [ ] The chip row holds Filters and "Only shows I've rated", and the paused-filters line sits under it. There's no Hiding line.
- [ ] Every rated show is listed, newest rating first, the one off your services included. Each card ends with its face and "Your rating: <word>".
- [ ] In the sheet, "Your ratings" sits under Genres and Tropes, and List order's choices are greyed out with the "Newest rating first" line.
- [ ] Remove the chip. The usual list, chips and Hiding line come back as they were.

## 1.1.0: Liked it and Not for me

Set the viewport to 360 wide. Open a show that's watched and not rated, which has the most buttons.

- [ ] Mark as watched, Rate this show, Liked it and Not for me all show, with Liked it and Not for me side by side.
- [ ] Tap Liked it, then Not for me. The pressed one has a check mark, and Liked it un-presses.
- [ ] With Not for me on, its line and Undo show, and Undo clears them.
- [ ] Every button is at least 44px tall, nothing is clipped, and nothing scrolls sideways.

## 1.1.0: More like this

Set the viewport to 360 wide, then check 390 too. Open The Lantern Years (http://localhost:5199/show/90001).

- [ ] "More like this" is below the buttons and above the LezWatch.TV link. Diamond Girls is first, and its line reads "Picked by LWTV" after the years.
- [ ] The other rows name what they share ("Drama", "Period drama"). Quiet Coast and Cross Fade aren't there, because the default filters hide them.
- [ ] Each row is at least 44px tall, long titles wrap, and nothing scrolls sideways.
- [ ] In Settings, narrow the services to one the fixture shows don't use. The rows then read "Not on your services".
- [ ] Scroll down and tap Diamond Girls. It opens at the top, and its back link is named "Back to The Lantern Years". Back returns to The Lantern Years at the same place, with the Diamond Girls row focused.
- [ ] On Diamond Girls, tap Not for me, then Back. The Lantern Years no longer lists it, focus is on "More like this", and the page is where it was (or at its new bottom, now that it is one row shorter).

## 1.2.0: Tonight

Set the viewport to 360 wide, then check 390 too. Like at least one watched show first (The Lantern Years works), so every choice has something to show.

The fixture's airing entries are dated November 2026, so On air this week reads "Nothing airing this week that we track." To see rows, open the browser console before Tonight loads and wrap `fetch` so `/api/shows` returns `airing` entries dated today, tomorrow and the day after: one timed, two all-day, one of them episode 1.

- [ ] Tonight (http://localhost:5199/) reads "Tonight", the region and services line, "What are you in the mood for?" and the three choices, each with an icon, a title and a count line.
- [ ] The bottom bar has five tabs, Tonight · Shows · Filters · Settings · Help, with Tonight current. No label wraps.
- [ ] Tap Surprise me. The card opens under it with a title, a meta line, See the show and Try another, side by side and each at least 44px tall. Try another changes the show. Tapping Surprise me again closes it.
- [ ] Open the card, tap See the show, then Back. The same card and show are there.
- [ ] On air this week groups rows under "Tonight · …" and the next days. All-day rows read "All day", a first episode reads "Premiere", and a show on your services reads "Also on …".
- [ ] Something new (http://localhost:5199/tonight/new) has a "Tonight" back link, the title, the count line and cards with a "Because you liked …" line. Open a card, then Back: the list is where it was.
- [ ] A comfort rewatch (http://localhost:5199/tonight/rewatch) lists The Lantern Years with "Ended 2023 · 3 seasons".
- [ ] On every screen nothing scrolls sideways and every link and button is at least 44px tall.

1.3.0 renamed this screen to This week and split On air this week in two. The boxes above are kept as the record of 1.2.0; check 1.3.0 and later with the next section.

## 1.3.0: This week

Set the viewport to 360 wide, then check 390 too. Like at least one watched show first (The Lantern Years works), so every choice has something to show. Start with an empty watch list.

The fixture's airing entries are dated November 2026, so both airing sections are empty until you give them rows. To see rows, open the browser console before This week loads and wrap `fetch` so `/api/shows` returns `airing` entries dated today, tomorrow and the day after: one timed, two all-day, one of them episode 1, across at least two shows on your services.

- [ ] This week (http://localhost:5199/) reads "This week" and the region and services line, then "Your shows on air this week", then "What are you in the mood for?" with the three choices, then "Other shows on your services".
- [ ] The bottom bar has five tabs, On Now · Shows · Filters · Settings · Help, with On Now current. No label wraps.
- [ ] At 320 wide with the browser's text size raised, all five tab labels still fit on one line, and none is cut off.
- [ ] Without airing rows and with an empty watch list, Your shows on air this week reads "Add shows to your watch list to see them here first." and Other shows on your services reads "Nothing else on your services this week."
- [ ] Open a show from Other shows. Under its title, "Add to watch list" sits above Mark as watched, with "Your watch list shows come first on This week." under it. It's at least 44px tall and fits the width.
- [ ] Tap Add to watch list. It reads "On your watch list" with a check, in green.
- [ ] The show's back link is named "Back to This week". Tap it: This week comes back where it was, with the row you opened focused.
- [ ] With airing rows, the watch-listed show's airings move to Your shows on air this week, by day ("Tonight · …" first), each on a light pink card. It's no longer listed under Other shows on your services.
- [ ] Each card has the time (or "All day"), the title, the episode line ("Premiere" for episode 1), "Also on …" for a show on your services, and the LWTV ring on the right. Long titles wrap.
- [ ] Put a show on your watch list that has no airings this week, and take the other off. Your shows on air this week reads "None of your shows air this week."
- [ ] Something new (http://localhost:5199/tonight/new) and A comfort rewatch (http://localhost:5199/tonight/rewatch) have a "This week" back link, named "Back to This week".
- [ ] On every screen nothing scrolls sideways and every link and button is at least 44px tall.

## Compare with the design

Compare against `docs/design/screens/b2-filter-sheet.png` and `b3-nothing-matches.png`. The screenshots from each check are in `docs/design/checks/<version>/`. Add a new folder when the layout changes on purpose. There is no design board for setup's Genres step or the sub-pages: the 0.4.0 screenshots are the record.

Known differences, left as they are (as of 0.1.0):

- B2: the switch rows have no box around them, and the selected trigger segment has a pink outline.
- B3: Home also shows the filter summary, the death switch and the "0 shows" count above the empty state, and each filter chip has its own remove button. These came in after the design was drawn.

As of 0.4.0:

- The main page's Trigger warnings and Stars are below the fold, so Stars needs a scroll. Only the Genres and Tropes buttons have to be visible without one.
- The chip row on Home scrolls sideways on its own when there are many chips. The page itself doesn't.
- On the sub-pages and the setup term steps, "Search genres" or "Search tropes" shows twice, once as the field's label and once as its placeholder.

## Last check

1.2.0, 2026-12-30, only the "Tonight" section, at 360x780 in the built-in browser. Every box passed after one fix: See the show and Try another were 38px tall, and are now 44px. The page is 360px wide on every screen. Screenshots in `docs/design/checks/1.2.0/`:

- `d1-tonight-360x780.jpg`: Tonight on first load, before On air had rows.
- `d1-tonight-surprise-360x780.jpg`: the Surprise card open, with On air this week below.
- `d1-tonight-on-air-360x780.jpg`: On air this week with rows over three days.
- `d2-something-new-360x780.jpg`: Something new, based on one liked show.
- `d3-comfort-rewatch-360x780.jpg`: A comfort rewatch with The Lantern Years.

1.1.0, 2026-12-23, only the "Liked it and Not for me" section, at 360x780 in the built-in browser, all boxes passed (Liked it and Not for me are 158x44 each). Screenshots in `docs/design/checks/1.1.0/`:

- `c1-marks-unpressed-360x780.jpg`: a watched, unrated show.
- `c1-marks-liked-360x780.jpg`: the same with Liked it on.
- `c1-marks-not-for-me-360x780.jpg`: the same with Not for me on, scrolled to the end.

The full check last ran at 0.4.0:

0.4.0, 2026-12-07, at 390x844 in the built-in browser, all boxes passed. Screenshots in `docs/design/checks/0.4.0/`:

- `a-setup-genres-390x844.jpg`: setup step 2, with Comedy included and Drama excluded.
- `b2-filter-sheet-main-390x844.jpg`: the sheet's main page.
- `b2-filter-sheet-genres-390x844.jpg`: the Genres sub-page, with Comedy included and Drama excluded.
- `b2-filter-sheet-tropes-390x844.jpg`: the Tropes sub-page, with Law enforcement included.
- `b1-genre-chips-390x844.jpg`: Home after applying from the Genres sub-page.
