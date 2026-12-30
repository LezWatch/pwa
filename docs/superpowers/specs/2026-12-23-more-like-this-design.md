# Similarity and "More Like This"

**Release:** 1.1.0. Branch off and PR into `release/1.1.0`.
**Part of:** the "Tonight" home screen work, piece 4 of 6 (agreed in brainstorming on 2026-12-23).

## Why

The app is moving to answer one question: *what do I watch tonight?* Two places need to know which shows are like which:

- **The show page.** Someone who just finished a show, or is looking at one they love, wants the next one. Today the page ends at its buttons and the LezWatch.TV link.
- **Tonight (piece 5).** "Something new like what I love" ranks unwatched shows against the person's whole liked set, not one show.

So this piece builds one ranking that runs on the phone and takes a set of shows, and uses it for a "More like this" section on the show page. The liked set is private (piece 1), so ranking against it must never leave the phone.

## The six pieces, for context

1. Liked and Not-for-me marks (done, PR LezWatch/pwa#209)
2. Title search on the phone, with the reusable `TitleSearch` (done, PR LezWatch/pwa#210)
3. Onboarding step "Shows you've loved" (done, PRs LezWatch/pwa#211 and #212)
4. **Similarity ranking and "More like this" on the show page** (this doc)
5. The Tonight home screen and its three modes (Tonight is home, five tabs)
6. "On air this week" from a catalogue field WordPress adds

## Goals

- A pure ranking module, `app/similar/rank.ts`, that scores every show in the catalogue against a **set** of seed shows. One seed for the show page, the liked set for Tonight.
- Shows hand-picked by LezWatch.TV's editors (the catalogue's `similar`) rank first, in both directions. Tag overlap fills the rest.
- A "More like this" section on the show page: up to 6 rows, each with a short reason ("Picked by LWTV", or shared genres and tropes).
- It respects the person's filters and Not for me. A show not on their services still shows, with "Not on your services".
- Everything works offline from the cached catalogue.

## Non-goals

- The Tonight screen and its modes. Piece 5 calls the ranking; this piece only makes sure it can.
- Learning from ratings beyond what "liked" already means. A Dislike doesn't push similar shows down.
- Changes to the catalogue, the Laravel sync or WordPress. `similar` is read as it is.
- Posters, a sideways scroller, or "Show more" in the section.
- A new usage flag. Opening a show from the section already sets `show`, as any show page does.

## Anti-goals

These would make it a failure even if it worked:

- **The liked set, or any seed, leaves the phone.** Ranking is done on the device from the cached catalogue.
- **A Not-for-me show shows up.** The show page promises "You won't see this in suggestions".
- **A show the person filtered out on purpose shows up** (a trigger level, queer death, an excluded genre or trope).
- **A row that looks streamable when it isn't.** Every other-service row says so.
- **Back from a suggested show lands somewhere other than the show the person came from.**

## What's there today

- **`similar`** (`Show.similar: number[]`) is the editors' hand-picked list from the WordPress field `lezshows_similar_shows` (`docs/api/app-catalogue-v1.md`). The contract drops ids that aren't in the catalogue and a show listing itself. In the local server's copy (2,266 shows, synced 2026-12-03), 44% of shows have a list, most with 1 to 3 picks and none with more than 6. Most links go one way: 308 of 2,329 are returned. The picks read well (The Mentalist lists Elementary, Bones, Person of Interest, The Blacklist).
- **Tags are coarse.** A show has about 1.9 tropes (37 terms), 2.2 genres (42 terms), one of 4 formats, and every show has at least one of each. Hand-picked pairs share more than random ones (genre overlap 0.46 vs 0.15, trope overlap 0.19 vs 0.07, by Jaccard), so tags carry signal, but with many ties.
- **Filters** (`results/filter.ts`): `passesFilters(show, s, c, marks)` is every filter except streaming, and returns false at once for Not for me. `showServices(show, a, s)` is the person's services for a show, empty when it streams on none of them or when the region is unknown (`regionKnown`). `byName` is the app's collator.
- **Reasons** (`search/hidden.ts`): `REASON_TEXT.services` is "Not on your services". `streamingNote` says when streaming can't be known.
- **Marks** (`results/marks.ts`): `useMarks()` reads watched, rated, liked and Not for me once per mount. `marks.liked` is the effective liked set. `showMark` gives the green check's label.
- **The show page** (`screens/ShowDetail.tsx`) loads the catalogue and availability together, and reads this show's own marks one by one. App mounts it with `key={`${attempt}-${id}`}`, so a new id is a new mount. Its sections run: title and marks, lines, LWTV score, actions (watched, rate, Liked, Not for me, the Not-for-me note), then `ShowLink`, then `BottomNav`.
- **Back** (`router.ts`): a show opened from the list carries `SHOW_FROM_LIST`, from search `SHOW_FROM_SEARCH`. `backFromShow()` goes `history.back()` for those and home otherwise. The back link's name is "Back to search" or "Back to your shows". `navigate` pushes state and doesn't scroll.
- **Rows** (`search/TitleSearch.tsx`): compact rows, `lw-app-search__row`, with the title and watched check, the years (`yearsText`), and one muted line. Search saves its place (`scrollY`, `showId`) in its own history entry before opening a show, and restores it before paint.
- **The fixture catalogue** (`tests/Fixtures/app/catalogue.json`) has 9 shows, 2 with `similar`.

## Approaches considered

What makes two shows similar:

- **Hand-picked only.** The most trustworthy, but 56% of show pages would have no section, and Tonight would have little to rank with.
- **Tags only.** Every show gets results, but they're coarse, and the editors' judgement is thrown away.
- **A mix.** Hand-picked first, in both directions, then tag overlap. **Picked** by Mika.

How it's built:

- **A. A pure ranking module, scored when asked.** One prep step per loaded catalogue, memoized on the catalogue object as search's `prepareSearch` is, then a plain loop over the shows. With 20 seeds that's about 45,000 small comparisons, well under a frame.
- **B. A precomputed "top N" table per show.** Fast lookups, but it doesn't help Tonight, which ranks against a liked set that changes, so A would be written anyway.
- **C. The server or WordPress computes it.** Ruled out: ranking against the liked set would send the likes off the phone, and the weights would live in two repos.

**Picked: A** by Mika. It covers both uses without anything leaving the phone.

Whether the section respects the person's setup:

- **Only what the Shows list would show.** A hand-picked show on another service quietly vanishes, and the section is often empty.
- **Everything, with a reason line**, as search does. Filtered-out shows still appear.
- **A mix: filters respected, other services shown with a reason.** **Picked** by Mika. Filters like trigger levels are set on purpose; "it's on a service I don't have" is worth knowing.

## Design

### The ranking (`app/similar/rank.ts`, pure, no React)

```ts
interface SimilarHit {
    show: Show;
    /** A seed lists this show in `similar`, or this show lists a seed. */
    picked: boolean;
    /** The tag score summed over the seeds. Higher is closer. */
    score: number;
    /** Up to two shared genre or trope names, for the row's "why". Empty for picked hits that share none. */
    shared: string[];
    /** The seed that contributed most: Tonight's "because you liked …". */
    because: number;
}

function prepareSimilar(c: Catalogue): PreparedSimilar; // memoized on the catalogue object (WeakMap)
function rankSimilar(
    p: PreparedSimilar,
    seeds: Iterable<number>,
    opts?: {
        eligible?: (show: Show) => boolean; // default: every show
        year?: number; // "this year" for on-air runs; default new Date().getFullYear()
    },
): SimilarHit[];
```

**Prepared once** per catalogue: shows by id, and the reverse of `similar` ("which shows list me"), so a pick counts in both directions. Term names come from `catalogue.terms`, and ids the dictionary doesn't have are skipped.

**Candidates:** every show that isn't a seed, passes `eligible`, and either is picked or shares at least one genre or trope with some seed. Era, network, format or country alone never make a show "like this". Seed ids not in the catalogue are ignored; with no known seeds the result is `[]`.

**Picked:** a candidate is picked when any seed lists it, or it lists any seed.

**Tag score against one seed** (the weights are a builder call within this order, and are named constants in one place):

| Part | Weight |
|---|---|
| Each shared genre | highest |
| Each shared trope | next, by the trope's `category` (1.2.0, Mika 2026-12-30): good 2.5, maybe and na 2 |
| Each shared bad or ploy trope (Bury Your Queers, Queerbaiting, Queer of the Week…) | 0.5, and never a hit on its own. Until 1.2.0 this was the death trope alone (Mika, after review) |
| "None!" (slug `none`) | nothing, and never named |
| Era: the year ranges overlap, or are close | above network |
| Each shared network | below era |
| Same format, shared country | small tie-breakers |

Era uses `year_start` and `year_end` (an on-air show runs to this year; a show with no `year_end` and not on air is one year). The closer the ranges, the more it adds, falling to nothing after about a decade apart. Mika asked that era count more than network.

**Several seeds:** a candidate's score is the sum of its tag scores against each seed, so a show close to two liked shows beats one close to one. `because` is the seed with the highest single score (picked seeds first), ties to the lower id.

**Order:** picked hits first, then by score, highest first, then by `lwtv_score` (null last), then `byName.compare(title)`, then id. Among picked hits the same order applies, so the closest pick leads.

**`shared`:** the genre and trope names the candidate shares with the seeds, most-shared across seeds first, genres before good tropes before other tropes on a tie, then by name; at most two. Bad and ploy tropes are named last, only when nothing else fills the two.

**Not this module's job:** filters, services, Not for me, watched. Callers pass `eligible`. That keeps Tonight free to use its own rules (for example, unwatched only).

### "More like this" on the show page

**Placement:** a `<section aria-labelledby>` with an `<h2>` "More like this", after the actions block (and the Not-for-me note) and before `ShowLink`. It's drawn only once the catalogue, availability and the device's marks (`useMarks()`) are all read, and left out when there are no rows, so it never flashes or shows a wrong row.

**Rows:** `rankSimilar(prepared, [id], eligible).slice(0, 6)`, where `eligible` is `passesFilters(show, settings, catalogue, marks)`. That leaves out Not for me, and respects tropes and genres, queer death, triggers, stars, Hide watched and Hide low-rated. "Only shows I've rated" is a way of viewing the list, not a filter, and is set aside (my call): with it on, only rated shows would ever appear.

```
More like this
  Elementary                     ✓
  2012–2019 · Picked by LWTV
  ─────────────────────────────────
  Person of Interest
  2011–2016 · Crime, Drama
  Not on your services
  ─────────────────────────────────
  … (up to 6)
```

Each row, in the search row style (the same class names, so one look):

- Line 1: the title, with the green watched check (`showMark`).
- Line 2: the years (`yearsText`) and the reason, joined by " · ": "Picked by LWTV" when `picked`, otherwise the `shared` names joined by ", ". With no years, just the reason.
- Line 3, only when it applies: "Not on your services" (`REASON_TEXT.services`), in the muted warning style. Left out when streaming can't be known (`streamingNote` isn't null), as in search; there's no note in this section (my call): the show page isn't about the list.
- Order is the ranking's, not services-first (my call): the line says what's needed.
- The whole row is one link, `<a href="/show/:id">`, at least 44px tall. A modified click is left to the browser.

**Opening a row** (plain click):

1. Save this page's place in its own entry: `history.replaceState({ ...history.state, similar: { scrollY, showId } }, …)`. The entry's `from` is kept, so this show's own Back still works later.
2. `navigate({ name: 'show', id }, { state: { from: 'similar', title } })`, where `title` is the current show's title, for the back link.
3. The new show page opens at the top (`window.scrollTo(0, 0)` on mount when `from` is `'similar'` **and** the entry has no saved `similar` place, my call: `navigate` doesn't scroll, and the row was near the bottom). An entry with a saved place is a page being come back to, so it restores instead. In A → B → C, Back from C to B restores B, with no jump to the top first.

**Back from a show opened here:** `backFromShow()` also goes `history.back()` for `from: 'similar'`. The back link's accessible name is "Back to {title}". The previous show page mounts again. Once its data and marks are read (not once the section is drawn), it restores `scrollY` before paint, focuses the row it opened, as Search does, and drops the saved place. Chains (A → B → C) work, because each page keeps its own entry. The Shows tab is unchanged: `backToList()` goes home when `from` isn't `'list'`.

**When the opened row is gone** (my call): B was marked Not for me, or watched with Hide watched on, so A's section no longer lists it. `scrollY` is still restored. Focus goes to the section's heading (`tabIndex={-1}`), or, when the section has no rows, to the page's `<main>`, which is the same as a first visit.

**Code sharing (builder call):** the row markup may be pulled out of `TitleSearch` as a small `ShowRow` component used by both, or the section may draw its own rows with the same classes. Either way, search's behaviour and markup don't change.

## Testing

- **Ranking (`rank.test.ts`):**
  - Picked in both directions (seed lists it; it lists the seed), and picked above any tag-only hit.
  - Genre weighs more than trope; era more than network; a candidate with only era, network, format or country in common isn't a hit.
  - Era closeness: overlapping ranges beat close ones beat a decade apart; on-air and single-year shows.
  - Several seeds: a show close to two seeds beats one close to one; seeds never appear as hits; unknown seed ids ignored; no seeds → `[]`.
  - `eligible` filters candidates; `because` names the best seed; `shared` order and its cap of two; unknown term ids skipped.
  - Tie order: `lwtv_score`, then name, then id.
  - `prepareSimilar` returns the same object for the same catalogue.
- **Show page (Testing Library):**
  - The section lists up to 6 rows in rank order with "Picked by LWTV" and shared names; it's left out with no rows.
  - Not for me and filtered shows are left out; an other-service show has "Not on your services"; no such line without a region.
  - Nothing is drawn until marks are read.
  - A click saves the place and opens the show with `from: 'similar'`; the new page is at the top; its back link reads "Back to {title}" and goes back; the old page restores its place and focuses the row; with the row gone it restores the scroll and focuses the heading; a chain's middle page restores rather than jumping to the top.
  - A modified click is left to the browser.
- **Router:** `backFromShow` goes back for `from: 'similar'`.
- **Phone layout check** (`docs/runbooks/phone-layout-check.md`), a new section at 360px: the section with a long title, a picked row, a shared-tags row, an other-service row, and Back from a suggested show.

## Left to the builder

- The weights' numbers, within the order above, and the era fall-off curve.
- Whether rows come from a shared `ShowRow` component.
- CSS for the section heading and spacing, with the design system's tokens and the `lw-app-` naming.
