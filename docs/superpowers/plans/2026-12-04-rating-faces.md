# Rating Faces Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the rate sheet's numbers 1 to 5 with five faces, and show the viewer score as a face worked out from the average.

**Architecture:** One new module, `resources/js/app/rating/faces.tsx`, owns the value → word → icon table, the rounding rule and the five inline SVGs. The rate sheet, the show screen's "Your rating" line and `ViewerScore` read from it. The wire value stays `RatingValue` (1 to 5), so the store, `sendRating` and the server are untouched.

**Tech Stack:** React + TypeScript, Vitest + Testing Library (jsdom), plain CSS in `resources/js/app/app.css`.

**Spec:** `docs/superpowers/specs/2026-12-04-rating-faces-design.md`

## Global Constraints

- Value → word → Bootstrap Icons name: 1 Hate `emoji-angry`, 2 Dislike `emoji-frown`, 3 Meh `emoji-neutral`, 4 Like `emoji-smile`, 5 Love `emoji-heart-eyes`.
- SVG paths are copied from `node_modules/bootstrap-icons/icons/<name>.svg` (16×16 viewBox, `fill="currentColor"`). No icon font or CSS from `bootstrap-icons` is loaded on the phone.
- The faces are drawn `aria-hidden`. The word is the accessible name.
- Vibe = `Math.round(average)`, clamped to 1 to 5.
- The signed vote format, `docs/api/ratings-v1.md`'s `stars` field and every server file are unchanged.
- The rate sheet's "1 · Low" / "5 · High" line is removed.

## Review Focus

- An average just under a boundary (4.49) must show Like, and 4.5 must show Love. Pinned in Task 1.
- An out-of-range average from a bad response (0.4, 5.6, `NaN`) must not crash or show a blank face: clamp it, and treat `NaN` as Meh. Pinned in Task 1.
- Re-opening the sheet on a show already rated must start with the right face checked (today's "2 out of 5 checked" test, renamed). Pinned in Task 2.
- The disabled state while sending must still dim the faces and block a change. The existing `disabled` test covers it once its names are updated in Task 2.
- No "N out of 5" or "/ 5" text may remain anywhere a person reads it, including the show screen's "Your rating" line, which the spec didn't mention (my call: it becomes "Your rating: Like" with the face). Pinned in Task 2 and Task 3.

---

### Task 1: The faces module

**Files:**
- Create: `resources/js/app/rating/faces.tsx`
- Test: `resources/js/app/rating/faces.test.tsx`

**Interfaces:**
- Consumes: `RatingValue` from `../../store`.
- Produces:
  - `interface Face { value: RatingValue; word: 'Hate' | 'Dislike' | 'Meh' | 'Like' | 'Love'; Icon: () => JSX.Element }`
  - `const FACES: readonly Face[]`, in value order 1 to 5
  - `function faceOf(value: RatingValue): Face`
  - `function vibeOf(average: number): Face`

- [ ] **Step 1: Write the failing tests**

```tsx
// @vitest-environment jsdom
it('lists the five faces in value order with their words', () => {
    expect(FACES.map((f) => [f.value, f.word])).toEqual([
        [1, 'Hate'], [2, 'Dislike'], [3, 'Meh'], [4, 'Like'], [5, 'Love'],
    ]);
});
it('finds a face by value', () => expect(faceOf(4).word).toBe('Like'));
it('rounds the average to the nearest face, .5 up', () => {
    expect(vibeOf(4.49).word).toBe('Like');
    expect(vibeOf(4.5).word).toBe('Love');
    expect(vibeOf(2.5).word).toBe('Meh');
    expect(vibeOf(1).word).toBe('Hate');
});
it('clamps out-of-range averages and treats NaN as Meh', () => {
    expect(vibeOf(0.4).word).toBe('Hate');
    expect(vibeOf(5.6).word).toBe('Love');
    expect(vibeOf(Number.NaN).word).toBe('Meh');
});
it('draws each face as a hidden, filled 16px SVG', () => {
    for (const { Icon } of FACES) {
        const { container, unmount } = render(<Icon />);
        const svg = container.querySelector('svg')!;
        expect(svg.getAttribute('viewBox')).toBe('0 0 16 16');
        expect(svg.getAttribute('fill')).toBe('currentColor');
        expect(svg.getAttribute('aria-hidden')).toBe('true');
        unmount();
    }
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run resources/js/app/rating/faces.test.tsx`
Expected: FAIL, cannot resolve `./faces`.

- [ ] **Step 3: Implement `faces.tsx`**

Shared SVG props: `viewBox '0 0 16 16'`, `width/height 32`, `fill 'currentColor'`, `aria-hidden true`, `focusable false`. Copy each icon's `<path>` elements from `node_modules/bootstrap-icons/icons/`. Add a header comment crediting Bootstrap Icons (MIT). Spell the paths out in the file; don't import the SVG files.

- [ ] **Step 4: Run to see them pass**

Run: `npx vitest run resources/js/app/rating/faces.test.tsx`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add resources/js/app/rating/faces.tsx resources/js/app/rating/faces.test.tsx
git commit -m "feat(ratings): five rating faces and the vibe rounding rule"
```

### Task 2: Faces in the rate sheet and "Your rating"

**Files:**
- Modify: `resources/js/app/rating/RateSheet.tsx` (the `VALUES.map` fieldset, about lines 169–191)
- Modify: `resources/js/app/screens/ShowDetail.tsx:245`
- Modify: `resources/js/app/app.css` (`.lw-app-ratesheet__value` and `__ends`, about lines 1153–1201)
- Test: `resources/js/app/screens/ShowDetail.test.tsx` (lines 155, 167, 180, 190–194, 266, 291)

**Interfaces:**
- Consumes: `FACES`, `faceOf` from Task 1.

- [ ] **Step 1: Update the tests to the new names**

- Line 155: `for (const w of ['Hate', 'Dislike', 'Meh', 'Like', 'Love']) expect(within(sheet).getByRole('radio', { name: w })).toBeTruthy();`
- Line 167: the helper takes a `RatingValue` and clicks `faceOf(stars).word`.
- Lines 180, 194, 266, 291: `'Your rating: Like'` (4) and `'Your rating: Love'` (5).
- Lines 190–191: `'Dislike'` is checked, then click `'Love'`.
- New test, `'drops the number scale from the sheet'`: open the sheet and expect `sheet.textContent` not to match `/out of 5|· Low|· High/`.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run resources/js/app/screens/ShowDetail.test.tsx`
Expected: FAIL, no radio named "Hate".

- [ ] **Step 3: Implement**

- RateSheet: map over `FACES`. Each radio's `aria-label` is `face.word`. Inside the label, `<face.Icon />` then `<span className="lw-app-ratesheet__word" aria-hidden="true">{face.word}</span>`. Delete the `lw-app-ratesheet__ends` paragraph and `VALUES` (if nothing else uses it).
- ShowDetail line 245: `Your rating:` followed by the face icon and its word, from `faceOf(rating)`.
- CSS: `.lw-app-ratesheet__value` becomes a column (`flex-direction: column; gap: 0.25rem`), `min-height: 4.5rem`, word in `var(--text-small)`. The checked state keeps `--pink` and white, so the icon follows through `currentColor`. Remove `.lw-app-ratesheet__ends` and fix the comment above `__row` ("Five faces…").

- [ ] **Step 4: Run to see them pass, then the whole suite and types**

Run: `npx vitest run && npm run typecheck`
Expected: all pass, no type errors.

- [ ] **Step 5: Commit**

```bash
git add resources/js/app/rating/RateSheet.tsx resources/js/app/screens/ShowDetail.tsx resources/js/app/screens/ShowDetail.test.tsx resources/js/app/app.css
git commit -m "feat(ratings): rate with faces instead of numbers"
```

### Task 3: The viewer vibe, and docs

**Files:**
- Modify: `resources/js/app/results/ViewerScore.tsx`
- Test: `resources/js/app/results/ViewerScore.test.tsx`
- Modify: `docs/api/ratings-v1.md`, `docs/superpowers/specs/2026-12-04-ratings-service-design.md`

**Interfaces:**
- Consumes: `vibeOf` from Task 1. `ViewerScoreData` is unchanged (`average`, `count`).

- [ ] **Step 1: Update the tests**

- `'shows the vibe and the count once there is a score'`: `{ average: 4.2, count: 312 }` → text contains `'Like'` and `'312 ratings'`, and doesn't match `/\/ 5/`.
- `'rounds .5 up and says "1 rating"'`: `{ average: 4.5, count: 1 }` → `'Love'`, `'1 rating'`, not `'1 ratings'`.
- `'groups large counts'`: `{ average: 3.86, count: 12345 }` → `'Like'` and `'12,345 ratings'`.
- The icon test: the popcorn icon is still the first `svg`, `aria-hidden`, `fill="none"`, stroke. Drop `heart` from the regex in its last assertion (the Love face is an icon, not text) and keep `star` and `[★☆♥♡]`.
- The "not enough ratings" test stays as it is.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run resources/js/app/results/ViewerScore.test.tsx`
Expected: FAIL, finds "4.2 / 5".

- [ ] **Step 3: Implement**

Replace the `average.toFixed(1) / 5` span with the face from `vibeOf(score.average)`: `<Icon />` and the word, in `lw-app-viewer__value`. Leave the popcorn icon, heading and count as they are. Update the doc comment on `average` ("shown as the nearest face").

- [ ] **Step 4: Run to see them pass**

Run: `npx vitest run && npm run typecheck`
Expected: all pass.

- [ ] **Step 5: Docs**

In both docs, next to the `stars` field: one line saying the phone shows values as faces, with the five-row value/word table from Global Constraints, and the wire name stays `stars`.

- [ ] **Step 6: Commit**

```bash
git add resources/js/app/results/ViewerScore.tsx resources/js/app/results/ViewerScore.test.tsx docs/api/ratings-v1.md docs/superpowers/specs/2026-12-04-ratings-service-design.md docs/superpowers/specs/2026-12-04-rating-faces-design.md docs/superpowers/plans/2026-12-04-rating-faces.md
git commit -m "feat(ratings): show the viewer score as a face"
```
