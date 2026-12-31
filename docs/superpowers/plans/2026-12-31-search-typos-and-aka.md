# Search: Typos and "Also Known As" Names Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make title search forgive typos, find shows by their "also known as" names, and stop the accent stripping from damaging Thai, Japanese and other non-Latin titles.

**Architecture:** Everything stays in our own matcher, `resources/js/app/search/match.ts`. There's no new dependency. The five ranking groups become seven: a typo group goes below the exact groups for titles (and akas) and for terms. Aka names are prepared and matched like titles, and the hit records which aka won so `TitleSearch.tsx` can show "aka: …". The catalogue contract gains `aka` the same way it gained `added`.

**Tech Stack:** TypeScript, React, Vitest with Testing Library; Laravel and PHPUnit for the contract.

**Spec:** `docs/superpowers/specs/2026-12-31-search-typos-and-aka-design.md`

## Global Constraints

- Branch off and PR into `release/1.3.0`, never `production`. One PR per task.
- No new npm or Composer dependency.
- Nothing typed leaves the phone. No new usage flag.
- Native titles are never replaced by an aka anywhere in the app.
- Typo edits allowed by query word length: 1–3 → 0, 4–7 → 1, 8+ → 2. The distance is Damerau–Levenshtein: a wrong, missing, extra or swapped letter each counts as one edit.
- Typos only for query words made entirely of Latin, Greek or Cyrillic letters, with no digits.
- Words of 4–7 letters need the first letter to match before a typo counts.
- Combining marks are stripped only from Latin, Greek and Cyrillic letters, and the string is recomposed to NFC afterwards.
- `aka` in the contract is `[{ "title": string, "lang": string|null }]`, always present, `[]` when there are none. Schema stays 1.
- Search must take under 16 ms per keystroke on a mid-range phone against the real catalogue.
- 1.3.0 ships only after lwtv-underscores 8.5.0, which sends `aka`, is live.
- Checks before each PR, run on the host and never in the container: `vendor/bin/pint --test`, `php artisan test`, `npm run typecheck`, `npm test`, `npm run build:assets` (Node 26).

## Review Focus

1. **Typing one letter at a time.** Every prefix of "wynonna" and of "wyonna" (from `w` to the full word) must keep *Wynonna Earp* in the results once the prefix is 4 letters or longer, with no other show ranked above it. → Task 2, `keeps the show while typing a misspelling`.
2. **A title that is entirely non-Latin**, with no Latin part at all (`ไฟซ่อนรัก`). It has to be found by any of its words, by its start, and by a middle substring of 3 or more characters, never by typo. → Task 1, `finds a Thai-only title by start and middle`.
3. **An aka in another non-Latin script** (a Korean show with a Japanese aka). The Hangul must survive NFD and NFC so the aka can match. → Task 4, `matches a Korean title through a Japanese aka`.
4. **Mixed queries**: one Latin word with a typo plus one Thai word ("lvoe ออกแบบ" for `รับ(รัก)ออกแบบ Love design`). The typo applies to the Latin word only, and the title still matches. → Task 2, `allows a typo in the Latin word of a mixed query`.
5. **Old cached catalogues** with no `aka`, and malformed `aka` entries in a cached catalogue (not an array, an entry with no `title`). Search must not throw; bad entries are dropped. → Task 3, `withShowDefaults` tests.

---

### Task 1: Script-aware normalizing

**Files:**
- Modify: `resources/js/app/search/match.ts` (the `fold` function and its comment)
- Test: `resources/js/app/search/match.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `fold` keeps its signature `(s: string) => string`. `normalize(s: string): string[]` is unchanged in shape. Task 2 relies on `fold` output being NFC, so its script checks see whole characters.

- [ ] **Step 1: Write the failing tests** in the `normalize` and `searchShows` describes:

```ts
it('keeps marks outside Latin, Greek and Cyrillic', () => {
    expect(normalize('รับ')).not.toEqual(normalize('รบ'));
    expect(normalize('が')).not.toEqual(normalize('か'));
});
it('still strips Latin, Greek and Cyrillic accents', () => {
    expect(normalize('Amélie')).toEqual(['amelie']);
    expect(normalize('Ёлки')).toEqual(['елки']);
    expect(normalize('Ελλάδα')).toEqual(['ελλαδα']);
});
it('recomposes Hangul', () => {
    expect(normalize('사랑')).toEqual(['사랑']);
});

it('finds a Thai title by its words', () => {
    const shows = [show('รับ(รัก)ออกแบบ Love design')];
    expect(titles(shows, 'ออกแบบ')).toEqual(['รับ(รัก)ออกแบบ Love design']);
    expect(titles(shows, 'รัก')).toEqual(['รับ(รัก)ออกแบบ Love design']);
    expect(titles(shows, 'love design')).toEqual(['รับ(รัก)ออกแบบ Love design']);
    expect(titles(shows, 'รบ')).toEqual([]);
});
it('finds a Thai-only title by start and middle', () => {
    const shows = [show('ไฟซ่อนรัก')];
    expect(titles(shows, 'ไฟ')).toEqual(['ไฟซ่อนรัก']);
    expect(titles(shows, 'ซ่อน')).toEqual(['ไฟซ่อนรัก']);
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm test -- resources/js/app/search/match.test.ts`
Expected: FAIL on `keeps marks outside Latin…` and `รบ` (the current `fold` makes them equal).

- [ ] **Step 3: Change `fold` in `match.ts`**

NFD, then remove `\p{M}+` only where it follows a `\p{Script=Latin}`, `\p{Script=Greek}` or `\p{Script=Cyrillic}` letter (a lookbehind such as `(?<=[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]\p{M}*)\p{M}+`), then `.normalize('NFC')`, then `toLowerCase()`. Update the comment above it to say which scripts lose their marks and why.

- [ ] **Step 4: Run the tests to make sure they pass**

Run: `npm test -- resources/js/app/search`
Expected: PASS, including every existing `match.test.ts` and `TitleSearch.test.tsx` test.

- [ ] **Step 5: Commit**

```bash
git add resources/js/app/search/match.ts resources/js/app/search/match.test.ts
git commit -m "fix(search): keep Thai, Japanese and other non-Latin marks when folding"
```

---

### Task 2: Typo tolerance

**Files:**
- Create: `resources/js/app/search/typo.ts` (the distance check and the "may this word have typos" rules: pure, no catalogue knowledge)
- Create: `resources/js/app/search/typo.test.ts`
- Modify: `resources/js/app/search/match.ts` (`matchWords`, `bestHit`, `SearchHit.tier`, the tier table in comments)
- Test: `resources/js/app/search/match.test.ts`
- Create: `scripts/search-timing.ts` or a skipped-by-default Vitest file, the builder's choice. It's the one-off speed and flooding check, run against a downloaded copy of the real catalogue and not committed with the catalogue in it.

**Interfaces:**
- Consumes: `fold` / `normalize` from Task 1.
- Produces:
  - `typo.ts`: `export function allowedEdits(word: string): 0 | 1 | 2` (0 for words under 4 letters, with any digit, or with any letter outside Latin, Greek or Cyrillic); `export function typoMatches(query: string, word: string): boolean` (the query is within `allowedEdits(query)` of the whole word, or of a start of the word of length `query.length - 1`, `query.length` or `query.length + 1`, with the first-letter rule for 4–7 letters).
  - `match.ts`: `SearchHit.tier` becomes `0 | 1 | 2 | 3 | 4 | 5 | 6`. Title tiers are 0 (whole-query start), 1 (all starts), 2 (a middle match, no typo) and 3 (a typo). Term tiers are 4 (all starts), 5 (a middle match, no typo) and 6 (a typo). `term` is set only on tiers 4–6. Task 4 adds aka to the title tiers.
  - `matchWords(query, words)` returns `'start' | 'middle' | 'typo' | null`. When words differ in kind, the worst kind wins (typo is worse than middle, which is worse than start).

- [ ] **Step 1: Write the failing `typo.test.ts`**

```ts
describe('allowedEdits', () => {
    it('follows the length rule', () => {
        expect(allowedEdits('cat')).toBe(0);
        expect(allowedEdits('cats')).toBe(1);
        expect(allowedEdits('carmila')).toBe(1);   // 7
        expect(allowedEdits('wynonnas')).toBe(2);  // 8
    });
    it('gives none to words with digits or outside Latin, Greek and Cyrillic', () => {
        expect(allowedEdits('2021')).toBe(0);
        expect(allowedEdits('ออกแบบ')).toBe(0);
        expect(allowedEdits('上瘾上瘾')).toBe(0);
        expect(allowedEdits('любовь')).toBe(1);
    });
});
describe('typoMatches', () => {
    it('allows a substitution, a swap, a missing and an extra letter', () => {
        expect(typoMatches('wyonna', 'wynonna')).toBe(true);
        expect(typoMatches('wynnona', 'wynonna')).toBe(true);
        expect(typoMatches('carmila', 'carmilla')).toBe(true);
        expect(typoMatches('carmillla', 'carmilla')).toBe(true);
    });
    it('matches the start of a word while typing', () => {
        expect(typoMatches('wyon', 'wynonna')).toBe(true);
    });
    it('needs the first letter for 4 to 7 letters, not for 8 or more', () => {
        expect(typoMatches('cats', 'atsuko')).toBe(false);
        expect(typoMatches('xarmilla', 'carmilla')).toBe(true);
    });
    it('stops at the allowed edits', () => {
        expect(typoMatches('carmlia', 'carmilla')).toBe(false); // 7 letters, 2 edits
        expect(typoMatches('cramillla', 'carmilla')).toBe(true); // 9 letters, 2 edits
    });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm test -- resources/js/app/search/typo.test.ts`
Expected: FAIL, the module doesn't exist.

- [ ] **Step 3: Implement `allowedEdits` and `typoMatches` in `typo.ts`**

Use the optimal-string-alignment form of Damerau–Levenshtein with an early exit once every cell in a row passes the limit. Check scripts with `/^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]+$/u` on the folded word.

- [ ] **Step 4: Run it to make sure it passes**

Run: `npm test -- resources/js/app/search/typo.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing `match.test.ts` cases**

```ts
it('finds misspelled titles below exact ones', () => {
    const shows = [show('Wynonna Earp'), show('Wyonna Lane')];
    expect(titles(shows, 'wyonna')).toEqual(['Wyonna Lane', 'Wynonna Earp']);
});
it('ranks every title typo above every term match', () => {
    const shows = [show('Blood Ties', { tropes: [1] }), show('Vampire Academy')];
    const hits = searchShows(prepareSearch(catalogue(shows, TERMS)), 'vampirs');
    expect(hits.map((h) => [h.show.title, h.tier])).toEqual([['Vampire Academy', 3], ['Blood Ties', 6]]);
});
it('puts a typo in a term name in tier 6', () => {
    const hits = searchShows(prepareSearch(catalogue([show('Blood Ties', { tropes: [1] })], TERMS)), 'vampirse');
    expect(hits[0]).toMatchObject({ tier: 6, term: { kind: 'trope', name: 'Vampires' } });
});
it('makes no typo matches for short words or words with digits', () => {
    expect(titles([show('Bat Woman')], 'cat')).toEqual([]);
    expect(titles([show('Class of 2020')], '2021')).toEqual([]);
});
it('keeps the show while typing a misspelling', () => {
    const shows = [show('Wynonna Earp'), show('Wycliffe'), show('Lost Girl')];
    for (const q of ['wyon', 'wyonn', 'wyonna', 'wyonna e', 'wyonna earp']) {
        expect(titles(shows, q)[0]).toBe('Wynonna Earp');
    }
});
it('allows a typo in the Latin word of a mixed query', () => {
    expect(titles([show('รับ(รัก)ออกแบบ Love design')], 'lvoe ออกแบบ')).toEqual(['รับ(รัก)ออกแบบ Love design']);
});
```

Update the existing tier assertions to the new numbering: the old term tiers 3 and 4 become 4 and 5.

- [ ] **Step 6: Run them to make sure they fail**

Run: `npm test -- resources/js/app/search/match.test.ts`
Expected: FAIL on the new cases and the renumbered tiers.

- [ ] **Step 7: Extend `matchWords` and `bestHit` in `match.ts`**

A query word tries start, then middle (3+ characters), then `typoMatches` against each word in the string. Map title `start`, `middle` and `typo` to 1, 2 and 3 (0 still needs the whole-query start), and term kinds to 4, 5 and 6. The best term is now the first `start` match, else the first `middle` match, else the first `typo` match, in the existing kind and id order.

- [ ] **Step 8: Run the search tests to make sure they pass**

Run: `npm test -- resources/js/app/search`
Expected: PASS.

- [ ] **Step 9: Run the speed and flooding check** against the real catalogue (download `/api/shows` from production to the scratch directory; never commit it).

Time `prepareSearch` once, and `searchShows` for `wyonna`, `carmila`, `lost gril`, `cats`, `girl`, `love` and `house`. Record the times and the tier 3 and tier 6 counts for each in the PR description.
Expected: each search under 16 ms on a laptop with 4× CPU throttling (Chrome DevTools) as the mid-range phone stand-in, and no common word with more than about 30 typo hits (the plan's threshold for raising it, not the spec's). If either fails, stop and raise it in the PR. Don't loosen the spec's rules.

- [ ] **Step 10: Commit**

```bash
git add resources/js/app/search/typo.ts resources/js/app/search/typo.test.ts resources/js/app/search/match.ts resources/js/app/search/match.test.ts
git commit -m "feat(search): forgive typos in titles and term names"
```

---

### Task 3: `aka` in the catalogue contract

**Files:**
- Modify: `docs/api/app-catalogue-v1.md` (the example show, the field table row after `similar`, and an "added in 1.3.0" paragraph like `added`'s, linking the PWA ticket and the lwtv-underscores 8.5.0 ticket)
- Modify: `app/Catalogue/AppCatalogueContract.php` (`SHOW_FIELDS` gets `'aka'` after `'similar'`; `show()` validates it)
- Modify: `tests/Fixtures/app/catalogue.json` (every show gets `aka`: one with two entries including a `null` lang, the rest `[]`)
- Modify: `tests/Unit/AppCatalogueContractTest.php`
- Modify: `resources/js/app/types.ts` (`AkaName`, `Show.aka`)
- Modify: `resources/js/app/data.ts` (`withShowDefaults`)
- Modify: `resources/js/app/search/test-helpers.ts` (`show()` default `aka: []`)
- Test: `resources/js/app/data.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `export interface AkaName { title: string; lang: string | null }`, and `Show.aka: AkaName[]`, always an array after `withShowDefaults`.

- [ ] **Step 1: Write the failing PHPUnit cases**

Add these to `brokenCatalogues()`:

```php
'no aka' => [function ($d) { unset($d['shows'][0]['aka']); return $d; }, 'shows[0].aka: missing'],
'aka as an object' => [fn ($d) => self::setShow($d, 'aka', ['x' => ['title' => 'A', 'lang' => 'en']]), 'shows[0].aka: must be an array'],
'aka title not a string' => [fn ($d) => self::setShow($d, 'aka', [['title' => 5, 'lang' => 'en']]), 'shows[0].aka[0].title'],
'aka title empty' => [fn ($d) => self::setShow($d, 'aka', [['title' => ' ', 'lang' => 'en']]), 'shows[0].aka[0].title'],
'aka title with HTML' => [fn ($d) => self::setShow($d, 'aka', [['title' => '<b>A</b>', 'lang' => 'en']]), 'has HTML'],
'aka lang as a number' => [fn ($d) => self::setShow($d, 'aka', [['title' => 'A', 'lang' => 1]]), 'shows[0].aka[0].lang'],
'aka lang empty string' => [fn ($d) => self::setShow($d, 'aka', [['title' => 'A', 'lang' => '']]), 'shows[0].aka[0].lang'],
```

Also add `test_aka_may_be_empty_or_have_a_null_lang` for the passing shapes `[]` and `[['title' => 'Cable Girls', 'lang' => null]]`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `php artisan test --filter=AppCatalogueContractTest`
Expected: FAIL. `aka` isn't checked yet, and the sample has no `aka`.

- [ ] **Step 3: Add `aka` to the fixture, `SHOW_FIELDS` and `show()`**

`aka` must be a list. Each entry must be an object with a non-empty `title` checked by the existing `text()` helper, and a `lang` that's `null` or a non-empty string. Update the contract doc in the same commit, including the source (`lezshows_show_names`, `lezshows_alt_show_name`, `type`), the `''` → `null` rule and "the app doesn't read `lang` in 1.3.0".

- [ ] **Step 4: Run the PHP tests to make sure they pass**

Run: `php artisan test`
Expected: PASS, including the sync tests that read the fixture.

- [ ] **Step 5: Write the failing `data.test.ts` cases**

```ts
it('reads a missing aka as empty', () => {
    expect(withShowDefaults(cat({ aka: undefined })).shows[0].aka).toEqual([]);
});
it('drops malformed aka entries and keeps good ones', () => {
    const aka = [{ title: 'Cable Girls', lang: 'en' }, { lang: 'fr' }, 'x', { title: '  ', lang: null }, { title: 'Les Demoiselles', lang: 5 }];
    expect(withShowDefaults(cat({ aka })).shows[0].aka).toEqual([
        { title: 'Cable Girls', lang: 'en' },
        { title: 'Les Demoiselles', lang: null },
    ]);
});
it('reads an aka that is not an array as empty', () => {
    expect(withShowDefaults(cat({ aka: 'Cable Girls' })).shows[0].aka).toEqual([]);
});
```

`cat` is whatever single-show builder `data.test.ts` already uses. A `lang` that isn't a non-empty string becomes `null`, and an entry whose `title` isn't a non-empty string after trimming is dropped.

- [ ] **Step 6: Run them to make sure they fail, implement in `withShowDefaults`, add `AkaName` and `Show.aka` to `types.ts`, and add `aka: []` to `test-helpers.ts`'s `show()`**

Run: `npm test -- resources/js/app/data.test.ts`, then `npm run typecheck`
Expected: FAIL first, then PASS with no type errors. Extend the `withShowDefaults` doc comment with the 1.3.0 line.

- [ ] **Step 7: Commit**

```bash
git add docs/api/app-catalogue-v1.md app/Catalogue/AppCatalogueContract.php tests/Fixtures/app/catalogue.json tests/Unit/AppCatalogueContractTest.php resources/js/app/types.ts resources/js/app/data.ts resources/js/app/data.test.ts resources/js/app/search/test-helpers.ts
git commit -m "feat(catalogue): add also-known-as names to the app catalogue contract"
```

**Merge gate:** this PR can merge into `release/1.3.0` whenever it's ready. The release PR into `production` must wait until lwtv-underscores 8.5.0 is live and a real `lwtv:sync` passes. Say so in the PR description.

---

### Task 4: Aka matching and the "aka:" line

**Files:**
- Modify: `resources/js/app/search/match.ts` (`PreparedShow.akas`, `bestHit`, `SearchHit.aka`)
- Modify: `resources/js/app/search/TitleSearch.tsx` (the row, the hint)
- Modify: the stylesheet that holds `lw-app-search__term` (an `lw-app-search__aka` line in the muted style)
- Test: `resources/js/app/search/match.test.ts`, `resources/js/app/search/TitleSearch.test.tsx`

**Interfaces:**
- Consumes: `Show.aka: AkaName[]` (Task 3) and tiers 0–6 with `matchWords` returning `'typo'` (Task 2).
- Produces: `SearchHit.aka?: string`, the aka title that gave the show its tier. It's set only on tiers 0–3, and only when the aka beat the native title.

- [ ] **Step 1: Write the failing `match.test.ts` cases**

```ts
const chicas = () => show('Las Chicas del Cable', { aka: [{ title: 'Cable Girls', lang: 'en' }, { title: 'Les Demoiselles du téléphone', lang: 'fr' }] });

it('finds a show by an aka at the title tiers', () => {
    const [hit] = searchShows(prepareSearch(catalogue([chicas()], TERMS)), 'cable girls');
    expect(hit).toMatchObject({ tier: 0, aka: 'Cable Girls' });
});
it('carries the aka on a typo match', () => {
    const [hit] = searchShows(prepareSearch(catalogue([chicas()], TERMS)), 'cabel girls');
    expect(hit).toMatchObject({ tier: 3, aka: 'Cable Girls' });
});
it('uses the aka when it beats the title', () => {
    // Title "…del Cable" is tier 1; aka "Cable Girls" starts with the query, tier 0.
    const [hit] = searchShows(prepareSearch(catalogue([chicas()], TERMS)), 'cable');
    expect(hit).toMatchObject({ tier: 0, aka: 'Cable Girls' });
});
it('prefers the native title on a tie', () => {
    const s = show('Las Chicas del Cable', { aka: [{ title: 'Las Chicas Telefonistas', lang: 'es' }] });
    const [hit] = searchShows(prepareSearch(catalogue([s], TERMS)), 'chicas'); // both tier 1
    expect(hit).toMatchObject({ tier: 1 });
    expect(hit.aka).toBeUndefined();
});
it('picks the first aka when two tie', () => {
    const s = show('Untitled', { aka: [{ title: 'Moonlight Drive', lang: 'en' }, { title: 'Moonlight Road', lang: 'en' }] });
    expect(searchShows(prepareSearch(catalogue([s], TERMS)), 'moonlight')[0].aka).toBe('Moonlight Drive');
});
it('ignores an aka equal to the title', () => {
    const s = show('Amélie', { aka: [{ title: 'Amelie', lang: 'en' }] });
    expect(searchShows(prepareSearch(catalogue([s], TERMS)), 'amelie')[0].aka).toBeUndefined();
});
it("doesn't split words across title and aka", () => {
    expect(titles([chicas()], 'chicas girls')).toEqual([]);
});
it('matches a Korean title through a Japanese aka', () => {
    const s = show('사랑의 불시착', { aka: [{ title: '愛の不時着', lang: 'ja' }] });
    expect(searchShows(prepareSearch(catalogue([s], TERMS)), '愛の不時着')[0]).toMatchObject({ tier: 0, aka: '愛の不時着' });
    expect(titles([s], '사랑의')).toEqual(['사랑의 불시착']);
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npm test -- resources/js/app/search/match.test.ts`
Expected: FAIL, since there's no `aka` on hits.

- [ ] **Step 3: Implement in `match.ts`**

`prepareSearch` adds `akas: Array<{ title: string; words: Words }>` to each `PreparedShow`, dropping any whose `searchable(...).joined` equals the title's. `bestHit` works out the title's tier and each aka's tier with the same title rules. The lowest tier wins, the title wins ties, and the first aka wins ties between akas. Set `aka` only when an aka won. Term matching runs only when neither the title nor an aka matched.

- [ ] **Step 4: Write the failing `TitleSearch.test.tsx` cases**

```ts
it('shows the aka line under the title', () => { /* render with chicas(), type "cable girls" */
    expect(screen.getByText('aka: Cable Girls')).toBeTruthy();
});
it('shows both the aka line and a hidden reason', () => { /* chicas() marked Not for me */
    expect(screen.getByText('aka: Cable Girls')).toBeTruthy();
    expect(screen.getByText('Marked Not for me')).toBeTruthy();
});
it('shows no aka line on a term match', () => { /* a trope hit */
    expect(screen.queryByText(/^aka:/)).toBeNull();
});
```

Update the three existing hint assertions to the new hint text.

- [ ] **Step 5: Implement the row and hint in `TitleSearch.tsx`**

Rows carry `aka` from the hit, alongside `term`. Render `<span className="lw-app-search__line lw-app-search__aka">aka: {aka}</span>` between the title span and the years. The hint becomes `'Search titles, other names, tropes, genres and networks.'`.

- [ ] **Step 6: Run all checks**

Run: `npm test`, `npm run typecheck`, `npm run build:assets`
Expected: PASS.

- [ ] **Step 7: Phone layout check** (`docs/runbooks/phone-layout-check.md`) at 360px with the fixtures preview (`npm run preview:fixtures`): a result with a long native title, a long aka and a hidden reason. Note the result in the PR.

- [ ] **Step 8: Commit**

```bash
git add resources/js/app/search/match.ts resources/js/app/search/match.test.ts resources/js/app/search/TitleSearch.tsx resources/js/app/search/TitleSearch.test.tsx resources/css
git commit -m "feat(search): find shows by their also-known-as names"
```
