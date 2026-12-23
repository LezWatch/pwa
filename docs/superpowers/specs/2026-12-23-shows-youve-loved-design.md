# Setup Step "Shows You've Loved"

**Release:** 1.1.0. Branch off and PR into `release/1.1.0`.
**Part of:** the "Tonight" home screen work, piece 3 of 6 (agreed in brainstorming on 2026-12-23).

## Why

The app is moving to answer one question: *what do I watch tonight?* Two of Tonight's modes start from the shows a person liked: "something new like what I love" and the comfort rewatch. On day one the phone knows none, because nobody has rated or marked anything yet. So Tonight has nothing to work from at the moment people first meet it.

This step asks for those shows during setup. People find shows they've watched and enjoyed, by name or from a starter list, and tap to mark each one **Liked**. Liked is the private mark from piece 1: it stays on the phone and is never sent or counted, so a dozen setup taps don't move anyone's public viewer score.

## The six pieces, for context

1. Liked and Not-for-me marks (done, PR LezWatch/pwa#209)
2. Title search on the phone, with the reusable `TitleSearch` (done, PR LezWatch/pwa#210)
3. **Onboarding step "Shows you've loved"** (this doc)
4. Similarity ranking and "More like this" on the show page
5. The Tonight home screen and its three modes (Tonight is home, five tabs)
6. "On air this week" from a catalogue field WordPress adds

## Goals

- A new setup step, **step 4, "Shows you've loved"**, between Tropes and Safety. Setup becomes 6 steps: region, genres, tropes, loved, safety, stars.
- A search box at the top, and under it, while the box is empty, the **Shows We Love** as tappable rows, A to Z. Typing replaces the list with search results. Clearing the box brings the list back.
- Each row has a **thumbs-up toggle**. A tap on it marks or unmarks the show Liked (`setLiked`). The row's link is not followed inside this step (below), so nobody leaves setup by accident.
- **Skippable.** Continue always works. With no picks it reads "Skip for now", and with one or more it reads "Continue".
- A count above the button ("3 liked"), and a gentle hint while there are fewer than 3: "Pick 3 or more for better suggestions." It never blocks Continue.
- **A way in after setup:** a "Shows you've loved" row in Settings opens the same screen, with no progress bar and a "Done" button that returns to Settings. People who finished setup in 1.0 have no other way to reach the step.
- `TitleSearch` gains an optional list to show while the query is empty (`emptyShows`), so piece 5's Tonight screen can reuse the idea.

## Non-goals

- Ratings. This step never rates a show and never calls the ratings service.
- A new usage flag. Search typed here already sets `search` through `TitleSearch`, and the picks themselves are never counted.
- The Tonight screen, and what Tonight does with the picks. Those are pieces 4 and 5.
- Suggestions by popularity (`viewer_votes`) or by the person's genres and tropes. The starter list is the Shows We Love only.
- Marking Not for me from this step.

## Anti-goals

These would make it a failure even if it worked:

- **A setup tap counts as a vote.** Picks are `setLiked` only, never `setRating` or `sendRating`.
- **A tap leaves setup.** A tap on a row must never open the show page mid-setup.
- **The step blocks someone with no favourites.** Zero picks must be a normal way through.
- **A pick that looks like it didn't take.** The toggle must show its new state at once, and say so if the write fails.

## What's there today

- **Setup** (`app/screens/Setup.tsx`) picks a component by `step`: 1 Region (after an install screen), 2 Genres, 3 Tropes (`TermStep`, `next={4}`), 4 Safety (navigates to 5), 5 Stars (finishes setup). Each step is laid out with `SetupLayout` (progress bar, title, intro, footer line, Continue). Each loads the catalogue with `loadCatalogue()` and shows the same offline alert if it can't: "You're offline, and the show list hasn't downloaded yet. Connect once to finish setup."
- **Steps are numbered in several places:** `SetupStep = 1 | 2 | 3 | 4 | 5` and the `/^\/setup\/([1-5])$/` pattern in `app/router.ts`; `STEPS = 5` in `app/ui/Progress.tsx`; `SHELL_ROUTE` in `resources/js/sw-routing.js`; `whereIn('step', ['1'…'5'])` in `routes/web.php`; and their tests (`router` tests, `sw-routing.test.ts`, `tests/Feature/AppShellTest.php`, `tests/Feature/ServiceWorkerTest.php` if it lists paths). The step components' tests check the step they navigate to.
- **Setup after it's finished.** Region knows it's a later visit from `settings.setupComplete`: no progress bar, "Save" instead of "Continue", and Save goes back with `navigate({ name: regionOpener() }, { replace: true })`. Settings opens it with `navigate({ name: 'setup', step: 1 }, { state: { from: 'settings' } })`. `resolveRoute` allows any setup step once a region is saved.
- **`TitleSearch`** (`app/search/TitleSearch.tsx`) takes the catalogue, availability, settings, marks, a controlled `query`, `onPick`, an optional `rowAction(show)` drawn beside each row's link, and `label`. With an empty query it shows the hint "Search titles, tropes, genres and networks." It shows a row's hidden reason ("Not on your services", …) and, with no known region or no availability, a streaming note above the results. It calls `noteFeature('search')` once a mount when the query first has text.
- **Liked** (`store/shows.ts`): `setLiked(id, true)` marks the show watched, stores Liked and clears Not for me, in one transaction. `setLiked(id, false)` removes only the Liked mark; watched stays. A rating, once there is one, decides whether a show is liked, and rating a show deletes its stored Liked mark.
- **Marks** (`app/results/marks.ts`): `useMarks()` reads them once per mount. `marks.liked` is the effective liked set (rated Like or Love, or Liked and unrated, minus Not for me). `marks.rated` and `marks.ratings` give each rated show.
- **Shows We Love** are `show.we_love` in the catalogue (missing on older catalogues, read as false by `loadCatalogue`).
- **Icons.** `ThumbsUpIcon` (this branch's first commit) is the Liked mark. The heart is LezWatch.TV's "We love this show" and is never used for Liked.

## Approaches considered

All three reuse `TitleSearch` for search itself. They differ in where the starter list lives.

- **A. `TitleSearch` gets an `emptyShows` prop.** While the query is empty, it shows those shows as rows, under a heading, instead of the hint line. Same row markup, same `rowAction`, same "Show more" paging. The step stays small. Cost: one more mode in `TitleSearch` to test.
- **B. Pull the row out as `SearchRow`, and let the step draw the list.** `TitleSearch` stays as it is, but the step repeats the list, paging and count, and the two lists can drift.
- **C. Search returns Shows We Love for an empty query.** Ruled out: it puts a suggestion rule in the matcher, and the Search screen would show that list too.

**Picked: A**, so the row, the toggle and paging exist once, and piece 5 can use the same prop for its own starter list.

## Design

### `TitleSearch` changes

Two new optional props:

```ts
/** Shown as rows while the query is empty, in the order given, under `emptyHeading`. */
emptyShows?: Show[];
emptyHeading?: string;
/** false: no hidden-reason lines and no streaming note. For callers where "is it in my list" doesn't matter. */
reasons?: boolean; // default true
/** false: the row's title is plain text, not a link to the show, and `onPick` isn't used. */
rowLink?: boolean; // default true
/** With rowLink false: a click anywhere on the row, outside its action, calls this. */
onRowClick?(show: Show): void;
```

- **Empty query with `emptyShows`:** the hint line stays (it's the live status), and below it an `<h2>` with `emptyHeading`, then the rows. Paging is the same 40 and "Show more" as search results, and the page count resets when the query changes, as it does today. With an empty `emptyShows` array, the heading and list are left out and only the hint shows.
- **Empty query without `emptyShows`:** unchanged.
- **Rows** in the empty list are the same component path as result rows. They have no matched-term line (there's no query).
- **`reasons={false}`** (my call): the step doesn't care whether a show is on the person's services or hidden by filters, and "Not on your services" on half the Shows We Love would read as a reason not to like them. So the reason line and the streaming note are both left out. The watched check stays.
- **`rowLink={false}`** (my call, from the review): a link that toggles instead of opening its show would tell a screen reader the wrong thing, and it has no pressed state. So in this mode the title, years and lines are plain text in a `<div>`, and `rowAction` is the row's **only** control. For touch and mouse, a click anywhere else on the row calls `onRowClick`, so a tap on the title still toggles. The row's `<div>` gets that click handler but no role or tab stop: keyboard and screen-reader users use the button, which carries the name and pressed state. Opening the show in a new tab from this step is given up.
- The Search screen passes none of these props and doesn't change.

### The step (`app/setup/Loved.tsx`, step 4)

**Layout** (`SetupLayout`, step 4):

```
Step 4 of 6  ▓▓▓▓▓▓▓▓░░░░
Shows you've loved
Find shows you've watched and liked. We'll use them to suggest what to watch. Only this phone knows.

Search shows [______________]
Search titles, tropes, genres and networks.
Shows We Love
  Carmilla             2014–2016   [👍]
  Feel Good ✓          2020–2021   [👍 on]
  …
  [Show more]

            3 liked
      [ Continue ]
```

- **Title:** "Shows you've loved". **Intro** (the wording is the builder's, within this meaning): what to do, that it's used for suggestions, and that it stays on this phone.
- **Search label:** "Search shows". `autoFocus` off: on a phone, the keyboard would cover the starter list.
- **Starter list:** every show with `we_love`, sorted with `byName.compare(title)`, then by id. Heading "Shows We Love". If the catalogue has none, there's no list, only the hint.
- **Rows aren't links** (`rowLink={false}`). `onRowClick` toggles Liked, the same as the thumbs-up, so a tap anywhere on the row works. Nothing in the step navigates to a show. `onPick` is a no-op.
- **Footer** (above the button): "N liked", where N counts the shows liked **now**: `marks.liked` as read on mount, with this visit's toggles applied. Liked shows from earlier (the show page, a rating, a backup) count too. While N < 3, a second line: "Pick 3 or more for better suggestions." At N = 0 the count line is left out and only the hint shows.
- **Button:** during setup, "Skip for now" when N is 0, "Continue" otherwise. Both go to step 5. After setup, "Done" (below).
- **Data:** `loadCatalogue()` and `getSettings()`, as `TermStep` does, with the same offline alert during setup. After setup (my call) the alert says "You're offline, and the show list hasn't downloaded yet. Connect to pick shows you've loved." and the Done button still goes back to Settings. Availability isn't loaded: with `reasons={false}` it isn't needed. `TitleSearch` gets `availability={null}`.
- **Query** is plain component state. It isn't kept in history: nothing in the step leaves it.

### The thumbs-up toggle (`rowAction`)

- A `<button type="button">` with `aria-pressed`, the accessible name `Liked: {title}`, and `ThumbsUpIcon` (decorative). At least 44×44px. Pressed shows the same pink border and fill as the show page's `.lw-app-pref[aria-pressed='true']`.
- **Rated shows** (`marks.rated` has the id): the rating decides, so there's no toggle. The action slot shows the text "Rated" (muted), and a tap on the row does nothing. My call: the person can change a rating on the show page later, and changing it here would mean a ratings request mid-setup.
- **While the device is still read** (`marks` is null), the step draws nothing yet, like the other steps while they load. No row is ever shown without its toggle, so no tap is lost and none flashes the wrong state.
- **Leaving with a write pending:** Continue, Skip and Done don't wait. Each write is one IndexedDB transaction, which finishes after the screen changes.
- **State:** a `Map<number, boolean>` of this visit's toggles, laid over `marks.liked`. A tap flips the shown state at once and calls `setLiked(id, next)`. One write per show at a time: a second tap on the same show while its write is pending is ignored, as the show page does with Liked it. If the write fails, the shown state goes back and the error goes to `report`.
- **Not for me** shows: liking one clears Not for me, because `setLiked(true)` does. That's the intended rule from piece 1. The row needs no special note.
- **Watched:** `setLiked(true)` also marks the show watched. Un-liking leaves it watched. Both are intended. The row's green watched check follows `marks.watched` as read on mount, plus this visit's likes (a show liked now is watched now).

### After setup: from Settings

- Settings gets a row, after "Region and services" and before "Not for me": `ThumbsUpIcon`, "Shows you've loved", and a sub line "N liked" (or "None yet"). It opens `/setup/4` with `navigate({ name: 'setup', step: 4 }, { state: { from: 'settings' } })`. The count comes from `listLiked`-based `readMarks` (`marks.liked.size`), read once on mount.
- On `/setup/4`, when `settings.setupComplete` is true: no progress bar, the button reads "Done", and it goes back with `navigate({ name: 'settings' }, { replace: true })`. That swaps the entry so Back doesn't reopen the step. A visit typed straight into the address bar after setup also ends in Settings.
- Toggles are saved as they're tapped, so leaving with Back instead of Done loses nothing.

### Renumbering

- `SetupStep` becomes `1 | 2 | 3 | 4 | 5 | 6`, the router pattern `[1-6]`, and its comment "region, genres, tropes, loved, safety, stars".
- `Progress`: `STEPS = 6`.
- `Setup.tsx`: 4 Loved, 5 Safety, 6 Stars.
- `Tropes` keeps `next={4}`, which is now Loved. Loved goes to 5. Safety becomes step 5 and goes to 6. Stars becomes step 6.
- `SHELL_ROUTE`: `setup\/[1-6]`. `routes/web.php`: `'1'` to `'6'`.
- Tests: router parse/path and redirect tests, `sw-routing.test.ts`, `AppShellTest` (`/setup/6` served, `/setup/7` not), and every step test that checks a step number or the "Step N of 5" text.
- **Someone mid-setup when the update lands** (my call): their URL is a step number, so `/setup/4` that was Safety now opens Loved, and `/setup/5` that was Stars now opens Safety. That's one extra screen, never a skipped one. Nothing to migrate.

## Testing

- **`TitleSearch`:** with `emptyShows` and an empty query, the heading and rows show in the given order, with Show more; typing replaces them with results, and clearing brings them back; an empty array shows only the hint; `rowAction` is drawn on empty-list rows; `rowLink={false}` draws no link and calls `onRowClick` on a row click but not on a click on the action; `reasons={false}` drops the reason line and the streaming note; the Search screen's behaviour is unchanged.
- **Loved step:**
  - Shows We Love listed A–Z; non-We-Love shows not in the list.
  - A tap on the thumbs-up marks Liked (`isLiked` true, watched true), and again unmarks it (watched stays true); `aria-pressed` follows.
  - A tap on the row's title toggles; the row has no link; the button is the only tab stop in the row.
  - Never calls `setRating` or `sendRating`.
  - A rated show shows "Rated" and no toggle.
  - Two quick taps change the state once.
  - A failed write puts the toggle back and reports.
  - Count and hint: 0 → hint and "Skip for now"; 1 and 2 → "N liked", hint, "Continue"; 3 → "3 liked", no hint. Shows liked before the visit count.
  - Continue and Skip go to `/setup/5`.
  - After setup: no progress bar, "Done", goes to Settings with `replace`.
  - Offline alert when the catalogue can't load, with the after-setup wording when setup is done.
- **Settings:** the row shows, with "None yet" and with a count, and opens `/setup/4` with `from: 'settings'`.
- **Renumbering:** router, Progress, the step tests, `sw-routing.test.ts`, `AppShellTest`.
- **Phone layout check** (`docs/runbooks/phone-layout-check.md`) at 360px: the step with a long title, a pressed and an unpressed toggle, a "Rated" row, the footer with the hint, and the keyboard up; the Settings row.

## Left to the builder

- The intro's exact words, within the meaning above.
- CSS for the toggle and the "Rated" text, with the design system's tokens and the `lw-app-` naming.
- Whether the row click and the thumbs-up share one handler.
