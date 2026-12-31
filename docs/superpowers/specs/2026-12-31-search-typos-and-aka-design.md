# Search: Typos and "Also Known As" Names

**Release:** 1.3.0 "Search" ([milestone 18](https://github.com/LezWatch/pwa/milestone/18)). Branch off and PR into `release/1.3.0`.
**Builds on:** [Title search on the phone](2026-12-23-title-search-design.md) (1.1.0).
**Waits for:** lwtv-underscores 8.5.0, which sends `aka` (Mika, 2026-12-31). 1.3.0 ships only after it, so the "aka:" line is tested on real data.

## Why

People misspell show names all the time. Today "Wyonna Earp" finds nothing, because the matcher only matches exactly, at the start of a word, or in the middle of one.

LezWatch.TV lists shows by their native title (*Las Chicas del Cable*, not *Cable Girls*), and people all over the world use it. Someone who knows the show as *Cable Girls* can't find it either, because the catalogue only sends one `title`. LezWatch.TV already stores the other names in an ACF "also known as" field, each with a language. They just don't reach the phone.

## Goals

- **Typo tolerance.** A misspelled show name still finds the show, ranked below exact matches.
- **"Also known as" names.** Every aka name, in every language, is searched like the title. A result that matched through one says so: *Las Chicas del Cable*, then "aka: Cable Girls".
- **Non-Latin titles match correctly.** Thai, Japanese and other scripts stop losing letters to the accent stripping (see "What's there today").
- Everything still runs on the phone, and nothing typed leaves it.

## Non-goals

- **Searching characters or actors.** That's a possible later milestone ("What show was Nicole Haught on?"). Nothing here should make adding it harder, but it isn't built.
- **Choosing a displayed title by the phone's language.** Shows stay under their native title everywhere. The aka's `lang` is sent and stored, but 1.3.0 doesn't use it.
- **"Did you mean…?"** Typo matches appear in the list, with no extra step.
- **A search library** (Minisearch, uFuzzy, Orama, FlexSearch) or remote search (Meilisearch). See "Approaches considered".
- **A new usage flag.** The `search` flag from 1.1.0 is unchanged.

## Anti-goals

These would make it a failure even if it worked:

- **A typo match ranks above an exact one.** Typing "Lost Girl" must put *Lost Girl* first.
- **Short queries flood the list.** "cat" must not match every title one letter away.
- **A result matched through an aka with no explanation.** Someone who typed English and got a Spanish title has to see why.
- **A typed query leaves the phone in any form.**
- **The native title is replaced** by an aka anywhere in the app.

## What's there today

- **The matcher** is `resources/js/app/search/match.ts` (spec: the 1.1.0 title search design). `prepareSearch(catalogue)` normalizes every title and term name once. `searchShows(prepared, query)` returns `SearchHit[]` in five tiers:

  | Tier | What matched |
  |---|---|
  | 0 | The title starts with the whole query |
  | 1 | The title, every query word a start match |
  | 2 | The title, at least one middle match |
  | 3 | A term name (trope, genre or network), every word a start match |
  | 4 | A term name, at least one middle match |

  Middle matches need a query word of 3 or more characters. Every query word must match within one string. Inside a tier, results are ordered by `byName`, then id.
- **Normalizing** (`fold`) does NFD, then removes **every** combining mark (`\p{M}`), then lowercases. That's right for "Amélie" → "amelie", but it also strips:
  - Thai vowel and tone marks: `รับ(รัก)ออกแบบ` becomes `รบ(รก)ออกแบบ`, so รับ ("receive") and รบ ("fight") are the same word (checked in Node on 2026-12-31);
  - Japanese dakuten after NFD: が becomes か;
  - Hindi and Arabic vowel marks and Hebrew points.

  Nothing goes missing, because the query is stripped the same way, but matching is looser than it should be for those scripts.
- **The result row** (`TitleSearch.tsx`) has line 1, the title with the watched check; line 2, the years; and line 3, *at most one* of the hidden reason or the matched term ("Trope: Vampires").
- **The catalogue** has about a thousand shows. Its contract is `docs/api/app-catalogue-v1.md`, checked by `app/Catalogue/AppCatalogueContract.php`, with samples in `tests/Fixtures/app/*.json`. Fields are added without a schema bump: WordPress ships the field first, then the PWA makes it required in the sync, and `withShowDefaults` (`app/data.ts`) fills it in for catalogues cached on phones before then. `seasons`, `we_love`, `added`, `airing` and trope `category` were all added this way.

## Approaches considered

- **A. Extend our own matcher.** Add typo tiers below the exact tiers, search aka names alongside the title, and limit typos and mark stripping by script. The ranking we've already tuned and tested stays the same. "Exact beats typo" and "title beats term" come from how the tiers are ordered, not from tuned weights. Each hit already knows what it matched, which is what drives the "aka:" line. Cost: we own a bounded Damerau–Levenshtein check (about 30 lines). Each keystroke scans every show, which is fine at a thousand shows and should stay fine with characters added.
- **B. Minisearch.** Typo tolerance built in, with an index that scales when characters arrive. But the ranking becomes a relevance score, so our order turns into tuned weights that only come close. A long trope name can outscore a short title. Working out which field matched means reading its per-field match details, and its typo tolerance doesn't understand Thai or CJK words, which have no spaces.
- **C. uFuzzy.** Small, fast, made for title lists, and it takes a custom sort. But it's tuned for Latin text: other scripts need its slower `unicode` mode, and its accent helper covers Latin only. It also searches plain strings rather than records with several fields, allows only one typo per word, and would replace just the 30-line typo check. We'd still write the mapping, the tiers and the labels ourselves.
- **Ruled out earlier:** Meilisearch (remote, so it breaks offline and the privacy promise), Fuse.js (whole-string scoring, noisy), Lunr (unmaintained since 2020), Pagefind (built for static HTML sites), SQLite FTS in the browser (about 1 MB, no typo tolerance).

**Picked: A** (Mika, 2026-12-31). It keeps the agreed ordering exactly, adds nothing to the download, and handles non-Latin scripts where the libraries don't.

## Design

### 1. The catalogue gains `aka` (WordPress first, then the PWA)

Each show gets an `aka` field: the ACF "also known as" entries, in the order they're stored.

```json
"aka": [
  { "title": "Cable Girls", "lang": "en" },
  { "title": "Les Demoiselles du téléphone", "lang": "fr" }
]
```

- **The source** (checked in lwtv-underscores on 2026-12-31) is the ACF repeater `lezshows_show_names` in `acf-json/group_lwtv_shows_details.json`. Each row has `lezshows_alt_show_name` (text) and `type` (a select of language codes such as `en`, `ar` or `ast`). The site's Meilisearch build already reads those rows in `php/meilisearch/build/class-alt-names.php` (`Alt_Names`), so the catalogue should reuse that reading rather than add a second one.
- `title`: string, plain text, trimmed. Entries with an empty title are dropped.
- `lang`: the ACF `type` code as stored (an ISO 639 code, such as `en` or `ast`; not a label). ACF stores `''` when no language was picked, and the catalogue sends that as `null` (my call). The app doesn't read `lang` in 1.3.0.
- Always present. A show with no other names sends `[]`, following the contract's rule that a field is never missing.
- An aka that's identical to the show's `title` after normalizing is dropped by the PWA when preparing search (the app's side, not WordPress's), so it never produces a pointless "aka:" line.

**Rollout, the same way as `added` and `airing`:**

1. **WordPress** (lwtv-underscores 8.5.0): send `aka` in `lwtv/v2/app/catalogue`. It's planned in that repo's own 8.5.0 milestone, not here. This section is the shape it should send.
2. **PWA contract**: document `aka` in `docs/api/app-catalogue-v1.md` (with the PWA and WordPress issue links, as the other added fields have), add it to `AppCatalogueContract.php`, the fixtures, and the `Show` type. Schema stays 1. Once WordPress ships it, the sync requires it.
3. **App**: `withShowDefaults` reads a missing `aka` as `[]` for catalogues cached before 1.3.0.

Because 1.3.0 waits for 8.5.0, there's no in-between state: the sync requires `aka` from the 1.3.0 release on, as it did for `added`.

### 2. Script-aware normalizing (`fold`)

- Combining marks are removed **only when they belong to a Latin, Greek or Cyrillic letter**. "Amélie" still becomes "amelie", "Ёлки" still becomes "елки", but Thai vowels, Japanese dakuten, Devanagari vowel signs, Arabic harakat and Hebrew points stay.
- After stripping, the string is recomposed to NFC, so Hangul and other decomposed text goes back to its normal form before the words are split and compared.
- The same `fold` still applies to titles, aka names, term names and the query, so the two sides always agree.

### 3. Typo matching

**Which query words may have a typo.** A query word gets typo tolerance only if:

- it's made entirely of Latin, Greek or Cyrillic letters (no digits: "2021" mustn't match "2020", and "911" mustn't match "9-1-1 Lone Star" by typo), **and**
- it's at least 4 characters long.

Allowed edits, counted as Damerau–Levenshtein distance (a wrong, missing, extra or swapped letter is one edit):

| Query word length | Edits allowed |
|---|---|
| 1–3 | 0 |
| 4–7 | 1 |
| 8+ | 2 |

**The first letter must match for words of 4–7 letters** (my call, after the review). Without it, a 4-letter word mid-typing would pull in a long tail: "cats" one edit from the starts "cas", "cts" and "ats". Most real misspellings keep the first letter ("wyonna", "carmila"). Words of 8 or more letters may get the first letter wrong too.

Scripts without spaces between words (Thai, Chinese, Japanese) get no typos. Their "words" are whole phrases, and one edit in those would match unrelated titles. They keep exact, start and middle matching. People abroad who don't read the script will usually type an aka, which does get typo tolerance.

**What a typo match is.** A query word typo-matches a word in the string when the distance is within the limit to **either** the whole word **or** the start of the word. So "wyon" finds "wynonna" while the person is still typing. Comparing against the starts of the word one letter shorter and one letter longer than the query word covers a missing or extra letter. The exact method is the builder's, within this meaning.

**A string matches** when every query word matches in that one string: by start, middle or typo. Words still can't be split across the title and a term, or across the title and an aka.

**Tiers.** The new typo tiers go below the exact tiers of the same kind:

| Tier | What matched |
|---|---|
| 0 | Title or aka starts with the whole query |
| 1 | Title or aka, every word a start match |
| 2 | Title or aka, at least one middle match, no typos |
| 3 | Title or aka, at least one word needed a typo **(new)** |
| 4 | A term name, every word a start match |
| 5 | A term name, at least one middle match, no typos |
| 6 | A term name, at least one word needed a typo **(new)** |

Every title or aka match, typo or not, still ranks above every term-only match. Inside a tier the order is unchanged: `byName` on the native title, then id.

### 4. Aka matching and the "aka:" line

- Each aka name is prepared the same way as the title (`searchable`). It's matched as its own string, just as each term name is.
- **An aka match ranks the same as a title match.** A show's best tier is the best of its title and all its akas.
- **Ties go to the native title.** If the title and an aka reach the same tier, the hit has no aka, and there's no "aka:" line. Among akas at the same tier, the first in the show's `aka` order wins.
- `SearchHit` gains `aka?: string`, the aka title that gave the show its tier. It's set only when an aka beat the title. `tier` widens to `0 | 1 | 2 | 3 | 4 | 5 | 6`, and `term` is set only on tiers 4–6.

**The row** (my call): the aka line goes **directly under the title**, before the years, in the muted text style:

```
Las Chicas del Cable
aka: Cable Girls
2017–2020
Not on your services
```

It's a separate line from the hidden reason and term line, so a hidden show matched by an aka shows both: the "aka:" line explains why it appeared, and the reason line explains why it isn't in the list. The "aka" line only ever appears on aka hits (tiers 0–3), and the term line only on term hits (tiers 4–6), so they never both show.

The empty-query hint changes to "Search titles, other names, tropes, genres and networks." (wording is the builder's, within that meaning).

### 5. Speed

Search still runs on every keystroke, with no wait. With about a thousand shows, each with a title, a few akas and a dozen or so term names, that's tens of thousands of short word comparisons per keystroke. The bounded distance check should stop as soon as the limit is passed. **Target: a search under 16 ms on a mid-range phone**, measured once on the real catalogue. If it misses, precomputing per word (for example a first-letter or length bucket) is the builder's call. It isn't a reason to change the approach.

## Tickets for milestone 18

Suggested split. 1 and 2 have no dependencies and can run in parallel. The WordPress side is lwtv-underscores 8.5.0's, and the release PR waits for it.

1. **Script-aware normalizing.** The `fold` fix (section 2) and its tests. Small, and it fixes a real bug on its own.
2. **Typo tolerance.** Sections 3 and 5: the new tiers 3 and 6, the length and script rules, the speed check.
3. **Aka in the contract.** Section 1's PWA steps: contract doc, `AppCatalogueContract.php`, fixtures, `Show` type, `withShowDefaults`. Can start against the fixtures before WordPress ships. Merging the "required" check into `production` waits for lwtv-underscores 8.5.0 to be live.
4. **Aka matching and the "aka:" line.** Section 4. Needs 2 (tier numbers) and 3 (the field).

## Testing

- **Normalizing (`match.test.ts`):** "Amélie" and "amelie" still match; Thai `รับ` and `รบ` no longer match each other; `รับ(รัก)ออกแบบ Love design` is found by `ออกแบบ`, by `รัก` and by "love design"; Japanese が and か don't match each other; a Cyrillic accent is still stripped; Korean text matches after a round trip through NFD.
- **Typos:** "wyonna" and "wynnona" find *Wynonna Earp* (substitution, transposition); "wyon" finds it as a prefix with a typo; "carmila" finds *Carmilla*; a 3-letter word ("cat") makes no typo matches; an 8+ letter word allows two edits and a 7-letter word doesn't; words with digits get no typos; Thai and CJK words get no typos; every exact tier ranks above tier 3, and tier 3 above every term tier; a typo in a term name lands in tier 6.
- **Aka:** "cable girls" finds *Las Chicas del Cable* at tier 0 with `aka: "Cable Girls"`; a typo in an aka ("cabel girls") lands in tier 3 with the aka set; a show whose title and aka both match at the same tier has no `aka`; the first aka wins a tie between akas; an aka equal to the title after normalizing is ignored; words can't be split across title and aka; a missing `aka` field (old cached catalogue) behaves as `[]`.
- **TitleSearch:** the "aka:" line renders under the title; an aka hit that is also hidden shows both the aka line and the reason line; term hits never show an aka line.
- **Contract and sync (PHPUnit):** a catalogue with `aka` passes; malformed entries (non-string `title`, wrong `lang` type) are rejected; once required, a show without `aka` is rejected.
- **Speed and flooding:** one timed run of a handful of queries against the real catalogue, noted in the PR. The same run counts the typo hits (tiers 3 and 6) for a few common 4- and 5-letter words ("cats", "girl", "love", "house"), so a long tail shows up before release rather than after.
- **First letter:** "cats" doesn't typo-match "ats…" words; "wyonna" still finds *Wynonna Earp*; an 8+ letter word with a wrong first letter still matches.
- **Phone layout check** at 360px: a result with a long native title and a long aka, plus a hidden reason.

## Left to the builder

- The exact Damerau–Levenshtein code and how prefix-with-typo is computed, within section 3's meaning.
- How the script checks are written (Unicode `\p{Script=…}` classes are the obvious route).
- Any speed precomputation, if the 16 ms target is missed.
- The CSS for the "aka:" line, using the existing `lw-app-search__line` styles.
- The hint wording.
