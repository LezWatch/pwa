# Liked and Not-for-me Marks

**Release:** the next milestone after 1.0.0 (to be named). Branch off and PR into its `release/x.y.z` branch.
**Part of:** the "Tonight" home screen work, piece 1 of 6 (agreed in brainstorming on 2026-12-23).
**Mockup:** [Tonight home screen](https://claude.ai/artifact/FXWhJYMQMJqUY8pf4VF6Un). It shows where these marks are used later. This piece adds no Tonight screen.

## Why

The app is moving to answer one question: *what do I watch tonight?* There will be three ways to answer it: something new like what I love, a comfort rewatch, and surprise me. All three need to know two things the phone doesn't record today:

- **Which shows you liked.** Rewatch picks from these, and "new like what I love" starts from them.
- **Which shows you never want suggested.** Otherwise the same rejected show comes back every night.

Ratings could carry the first one, but ratings are sent to the ratings service and feed the public viewer score. Onboarding (piece 3) will let people tap a dozen shows they've loved, and those taps must not count as votes. So **Liked** is a private mark that never leaves the phone.

This piece adds both marks, where they're stored and backed up, and the controls to set and undo them. Later pieces read them.

## The six pieces, for context

1. **Liked and Not-for-me marks** (this doc)
2. Title search on the phone
3. Onboarding step "Shows you've loved" (uses 1 and 2)
4. Similarity ranking and "More like this" on the show page
5. The Tonight home screen and its three modes (option C: Tonight is home, five tabs: Tonight · Shows · Filters · Settings · Help)
6. "On air this week" from a catalogue field WordPress adds

## Goals

- Two new marks per show, both kept on this device only:
  - **Liked**: "I've watched this and liked it."
  - **Not for me**: "Don't suggest this to me."
- Set and undo both from the show page.
- Not-for-me shows are left out of Browse all shows (today's Home list), with a count in the Hiding line.
- A Settings list of Not-for-me shows, where each one can be undone.
- Both marks are in the encrypted backup, are restored by import, and are cleared by Delete all data.
- `Marks` (`app/results/marks.ts`) carries both, so later pieces read them the way the filters read watched and rated today.

## Non-goals

- The Tonight screen, its modes, similarity, search and onboarding. Those are pieces 2 to 5.
- Sending either mark to any server, or counting it in the usage counts. If counts are wanted later, that is its own change, with `docs/privacy/usage.md` updated first. This includes the watched mark that Liked sets: a Liked tap on an unwatched show does **not** call `noteFeature('watched')`. Only the Mark as watched button does, as today. (My call: `watched` undercounts slightly, but no Liked tap reaches the counts in any form.)
- Snooze ("hide for 30 days"), a Watchlist, or "Watching now".
- A Liked filter or switch on Browse all shows.

## Anti-goals

These would make it a failure even if it worked:

- A Liked tap that reaches the ratings service, or changes a public score in any way.
- A Not-for-me show that can't be found again. Every hidden show stays reachable from Settings, and its page stays reachable from a link.
- Not-for-me hiding a show from **On air this week** (piece 6). That list was decided to be unfiltered.

## What's there today

- **The database** (`resources/js/store/db.ts`) is IndexedDB `lwtv` at `DB_VERSION = 1`, with stores `settings`, `watched`, `ratings` and `identity`. Its comment says the version is "never raised lightly", because a service-worker-cached older build can't open a newer database.
- **Watched and rated** are written in `store/shows.ts`. A rating needs a watched mark first, and un-marking watched removes the rating (after the server takes the vote back).
- **`Marks`** (`app/results/marks.ts`) is read once per screen mount, and holds `watched`, `rated`, `lowRated` and `ratings`. The filters in `app/results/filter.ts` take it as an argument.
- **Backup** (`store/backup-format.ts`, `store/import.ts`) is format version 1. The plaintext has `settings`, `watched`, `ratings` and `identity`. Import checks every list, and rejects a rating for a show that isn't watched.
- **Wipe** (`store/wipe.ts`) clears every store named in `STORES`.

## Approaches considered

The choice was how to store the two new lists without breaking the rule in `db.ts`.

- **A. A `marks` key in the `settings` store.** It follows the usage-counts precedent and needs no version bump, but both lists end up in one record that is rewritten on each tap.
- **B. Liked as a flag on the watched record, Not-for-me under a settings key.** This fits the meaning (liked implies watched), but an older cached build rewrites watched records without the flag and silently drops likes.
- **C. Raise `DB_VERSION` to 2 and add two real stores.** This is the cleanest data. The cost is the one the `db.ts` comment warns about.

**Picked: C.** We're still pre-release with four testers, who can be told to reload. This is the cheapest moment the app will ever have to take a version bump, and it gives each mark its own store, keyed by show the way watched and ratings are.

## Design

### Storage

`DB_VERSION` goes to **2**. Two stores are added, shaped like `watched`:

```ts
export interface LikedRecord  { showId: number; likedAt: number }
export interface HiddenRecord { showId: number; hiddenAt: number }

liked:  { key: number; value: LikedRecord }   // keyPath 'showId'
hidden: { key: number; value: HiddenRecord }  // keyPath 'showId'
```

The code calls Not-for-me `hidden`, and the UI always says "Not for me".

`upgrade(db, oldVersion)` creates the v1 stores when `oldVersion < 1` and the two new ones when `oldVersion < 2`, so a fresh install and an upgrade end up the same. `STORES` gains both names, so wipe clears them with no other change.

The comment at `DB_VERSION` is rewritten to say: raised to 2 on purpose, pre-release, testers told; the rule against raising it still holds after release.

**Older cached pages.** An older build that opens v2 gets a `VersionError`. Today's `blocking()` handler already makes open v1 tabs reload when v2 upgrades. The new build adds nothing for the reverse case: testers are told to close and reopen the app once. The release notes say so.

### The rules

| Action | Effect |
|---|---|
| Mark **Liked** | Also marks watched if it wasn't already. Removes Not-for-me if set. |
| Un-mark **Liked** | Removes only Liked. |
| Un-mark **watched** | Also removes Liked (and the rating, as today). |
| **Rate** the show | Removes the stored Liked mark in the same transaction. From then on the rating decides. |
| Mark **Not for me** | Removes Liked. Watched and the rating stay as they are. |
| Un-mark **Not for me** | Removes only that mark. |

**Effective liked**, which is what later pieces read: the show is rated Like or Love, **or** it has a stored Liked mark and no rating. A rating of Meh or lower is never liked. Not-for-me always wins: a hidden show is never in the effective liked set.

This keeps one source of truth per show. A rated show's rating speaks, and Liked is only for shows people haven't rated.

All writes go through `writeTx` with every store they touch (for example `['watched', 'ratings', 'liked']` for un-watching), so each action lands whole or not at all.

### Store API (`store/shows.ts`, re-exported from `store/index.ts`)

- `isLiked(showId)`, `listLiked()`, `setLiked(showId, liked)`
- `isHidden(showId)`, `listHidden()`, `setHidden(showId, hidden)`
- `setWatched(id, false)` also deletes from `liked`. `setRating` also deletes from `liked`.

### `Marks`

`readMarks()` adds two lists to the reads it already makes in one go. `Marks` gains:

- `liked: ReadonlySet<number>`: the **effective** liked set, worked out once here.
- `hidden: ReadonlySet<number>`

`NO_MARKS` gains empty sets.

### Filters (`app/results/filter.ts`)

- `passesFilters` returns false for a show in `marks.hidden`. This is not a switch: Not-for-me always hides.
- `ratedShows` ("Only shows I've rated") still lists every rated show, hidden ones included. It is the person's own record, so a rating stays findable.
- `HidingLine` / `hidingText` adds "N shows you marked Not for me" when N > 0 (my calls below):
  - **N** is the number of Not-for-me shows that would otherwise be in the list: shows that stream on your services and pass every other filter. `filterShows` counts them in the same pass, so the filter isn't run twice. Hidden shows that your filters would hide anyway aren't counted.
  - **Wording:** with no switches on, the line reads "Hiding: 3 shows you marked Not for me" in place of "Nothing". With switches on, it's added to the end of the list.
  - **The link:** the line itself is one `<button aria-expanded>`, so the link to the Settings list goes inside its panel ("See shows marked Not for me"), not in the button.
  - **"Only shows I've rated":** the count isn't shown while that mode is on, because hidden shows are listed then. `hidingText` takes the count as a new argument, and its callers pass it.
- The "nothing matches" suggestions (`suggest.ts`) never suggest undoing Not-for-me.

### Show page (C1, `screens/ShowDetail.tsx`)

There are two new toggle buttons in the actions row, next to Mark as watched. Both are real `<button aria-pressed>`, like Mark as watched.

- **Liked it.** It's shown while the show has no rating. Once rated, the rating face shows instead, and the button is gone. Pressing it while unwatched marks the show watched too, with no extra prompt.
- **Not for me.** When it's on, the page shows a short line: "You won't see this in suggestions or the show list. Undo." Undo un-marks it.

Both read their state before they show it, as Mark as watched does (`null` until the device answers, so the wrong state never flashes).

The title's green check (`markLabel`) is unchanged. Liked gets no mark on cards in this piece.

### Settings (C4)

A new row, "Not for me (N)", opens a list of those shows by title with an Undo button on each. If the list is empty, the row says "None yet".

- **Route** (my call): its own screen at `/settings/not-for-me`, so the Hiding line's link and Back both work the usual way. It gets a new `Route` entry (`parseRoute`, `routePath`, `resolveRoute` and router tests). The Settings tab stays highlighted, and Back goes to Settings.
- **Titles** come from the catalogue. A show id the catalogue no longer has is listed as "A show no longer listed" and can still be undone.
- **No catalogue yet** (offline first run, say): the list says "Show titles aren't available right now" and lists each mark as "Show #id". Undo still works. "A show no longer listed" is used only when a catalogue *is* loaded and lacks the id.

### Backup and import

- `BackupPlaintext` gains `liked?: Array<{ showId; likedAt }>` and `hidden?: Array<{ showId; hiddenAt }>`. The file format stays **version 1**. A backup from before this piece has neither, which imports as empty.
- Validation follows the existing pattern: integer show ids, no duplicates, finite times. A Liked entry for a show not in `watched` is invalid, the same as a rating. A show in both `liked` and `hidden` is invalid. A show with both a Liked entry and a rating is **not** invalid: import drops the Liked entry, because the rating decides (my call: the app can't produce this pair, so a file with it was hand-edited, and losing a redundant mark beats refusing the whole restore).
- Import's one transaction gains the two stores: it clears them and puts the restored entries.
- An older build importing a newer backup ignores the two keys, so the marks are lost silently. That's acceptable before release. The Settings import screen doesn't warn about it.

### Privacy docs

`docs/privacy/ratings.md` gains one short paragraph: Liked and Not for me are kept only on the phone and in the encrypted backup, and are never sent. The ratings tables don't change.

## Testing

- **Store (Vitest, fake-indexeddb):** each row of the rules table. The upgrade from a v1 database with data keeps watched, ratings and settings, and adds empty `liked` and `hidden`. A fresh install at v2. Wipe clears the new stores.
- **Marks:** effective liked for unrated+liked, Love, Like, Meh+liked-before-rating, and hidden+Love.
- **Filters:** hidden shows are left out of `filterShows` and kept in `ratedShows`. `hidingText` counts them.
- **Backup:** round trip with both lists. An old backup without them. Each invalid case is rejected.
- **UI:** the show page toggles, including Liked on an unwatched show, Liked gone after rating, and Not-for-me Undo. The Settings list with an unknown id.
- **Phone layout check** (`docs/runbooks/phone-layout-check.md`): the show page actions row at 360px with its fullest set: four buttons on a watched, unrated show (Mark as watched, Rate this show, Liked it, Not for me).

## Left to the builder

- Button copy and icons beyond "Liked it" and "Not for me". The heart (`LoveIcon`) is the obvious Liked icon.
- Whether the Settings list sorts by title or by when the show was hidden. Title is my suggestion.
- How the actions row wraps at 360px, as long as each target stays 44px or more.
