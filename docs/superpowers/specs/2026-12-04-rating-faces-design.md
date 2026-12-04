# Rating faces design

**Release:** 0.3.0, in the rate sheet PR (#111)
**Builds on:** `2026-12-04-ratings-service-design.md` (votes are 1 to 5) and the rate sheet (#10)

## Intent

A number from 1 to 5 asks people to grade a show. A face asks how it made them feel, which is closer to how LezWatch.TV's editors already judge shows (a yes, meh or no vibe). So the rate sheet offers five faces, and the show screen gives the viewers' result as a face too, not as "4.3 / 5".

## Goals

- The rate sheet's five choices are faces: Hate, Dislike, Meh, Like, Love.
- The viewer score on the show screen is a face and its word, worked out from the average.
- Nothing changes on the wire or on the server.

## Non-goals

- Showing the editors' call next to the viewer vibe. It already feeds into the show's own score.
- Showing the viewer vibe on show cards.
- Any change to the ratings API, the signed vote format or the stored values.

## Approaches

1. **Copy the five Bootstrap Icons face SVGs into `results/icons.tsx`** (picked). They're the exact icons wanted (`emoji-angry`, `emoji-frown`, `emoji-neutral`, `emoji-smile`, `emoji-heart-eyes`), weigh about 2 KB, take `currentColor` so selected and disabled states stay in CSS, and match how every other phone icon is drawn.
2. Load the `bootstrap-icons` font on the phone. Rejected: about 100 KB for five glyphs, and a second icon system.
3. Emoji characters. Rejected: they look different on each platform and can't take the selected-state color.

## Design

**Faces and values.** One shared table, in order:

| Value | Word | Icon |
|---|---|---|
| 1 | Hate | `emoji-angry` |
| 2 | Dislike | `emoji-frown` |
| 3 | Meh | `emoji-neutral` |
| 4 | Like | `emoji-smile` |
| 5 | Love | `emoji-heart-eyes` |

The value is still the `RatingValue` the store and `sendRating` use, so the signed vote (`lwtv-rating:v1:{showId}:{stars}:{timestamp}`) and the server are untouched.

**Rate sheet.** The five radio buttons stay radio buttons in the same fieldset, Hate to Love, left to right. Each shows its face, large enough to tap, with its word below. The accessible name is the word ("Love"), not "5 out of 5". The "1 · Low" and "5 · High" line under the row goes away, because the words say it. The checked face uses the existing selected styling.

**Your rating.** Once a show is rated, the line under the rate button reads "You rated {show title} as {face} {word}", for example "You rated The Lantern Years as Like". It replaces "Your rating: 4 out of 5".

**Viewer vibe.** `ViewerScore` keeps the popcorn icon and the "Viewer score" heading. Where it showed "4.3 / 5", it shows the face and the word, then "· 12 ratings". The face is the average rounded to the nearest whole value, with .5 rounding up (`Math.round`), clamped to 1 to 5. "Not enough ratings yet" is unchanged.

**Docs.** `docs/api/ratings-v1.md` and the ratings service spec keep the name `stars` for the wire field. Add a note that the phone shows the values as faces, with the table above.

## Left to the builder

- The face size and the spacing in the row, within the existing rate sheet styles.
- Whether the face helpers live in `icons.tsx` or a small `rating/faces.ts` that `icons.tsx` feeds.
- Updating tests that look for "N out of 5" or "4.3 / 5".
