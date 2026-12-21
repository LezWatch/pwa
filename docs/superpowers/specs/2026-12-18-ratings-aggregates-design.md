# Ratings aggregates

**Release:** 1.0.0 (the spec shipped in 0.6.1)
**Issue:** #18. Unblocks the last two items of #9.
**Website side:** LezWatch/lwtv-underscores#757 (the weekly viewer score ingest)
**Builds on:** the ratings service (0.2.0, `2026-12-04-ratings-service-design.md`), rating faces (`2026-12-04-rating-faces-design.md`), the app catalogue contract (`docs/api/app-catalogue-v1.md`)

**Status:** decisions agreed with Mika on 2026-12-18. Decision 4 was revised the same day.

## Intent

LezWatch.TV needs viewer scores to show on the website and to send back to phones. The PWA server holds the votes. This adds one authenticated endpoint that WordPress reads once a week. It returns totals per show and nothing that could identify a vote.

## How a score reaches a phone

```
phones --(signed votes)--> PWA server --(GET aggregates, weekly)--> WordPress
WordPress --(catalogue: viewer_score, viewer_votes, every 6h)--> PWA server --> phones
```

The phone never reads the aggregates endpoint. It reads `viewer_score` and `viewer_votes` from the catalogue, the same as now. Below the minimum, WordPress sends both as `null` and the show screen says "Not enough ratings yet". So the minimum count only has to be applied in one place, the WordPress ingest. Neither the catalogue contract nor the app changes.

## Decisions (Mika, 2026-12-18)

1. **The minimum rating count is a WP admin setting, default 10.** WordPress uses it at ingest to decide which scores to publish. Editors can change it without a PWA deploy.
2. **The PWA enforces a privacy floor of 5.** The endpoint never returns a show with fewer than 5 current votes, whatever WordPress is set to. With 2 or 3 raters, each one can work out roughly what the others voted. No admin setting can turn that off.
3. **"Controversial" means viewers are split among themselves.** It does not mean viewers disagree with the editors' score. A show is controversial when it has at least the floor's number of votes, **at least 30% of them are 1 or 2** (Hate or Dislike) **and at least 30% are 4 or 5** (Like or Love). The 30% is fixed in `config/ratings.php` (`controversial_percent`, a whole number so 3 in 10 is exactly 30%), not set from the environment or WP admin, until editors have real data to tune it with.
4. **The flag is editor-only until an administrator makes it public.** On the website, editors see it and only an administrator can show it on a show's public page. It never goes into the catalogue, so phones never see it, whatever the website does.

## Goals

1. `GET /api/ratings/aggregates` returns, per show with at least 5 current votes: the vote count, the average, the low and high counts, and the controversial flag.
2. Only WordPress can call it, using a shared secret.
3. The response holds no per-vote or per-key data and no timestamps.
4. The floor and the 30% share live in `config/ratings.php`, and the floor can't be set below 5.

## Non-goals

- Any change to the phone, the show screen or the catalogue contract. #9's "Not enough ratings yet" already appears when `viewer_score` is `null`.
- The WP admin setting and the ingest. Those are lwtv-underscores#757; see "Website side" below.
- Caching or precomputing. WordPress calls it once a week, and a `GROUP BY` over the `ratings` table is cheap at this size.
- Comparing viewer scores with the editors' 0–100 score.

## Anti-goals (a failure even if it works)

- **A show with fewer than 5 votes appears in the response,** even with its numbers blanked. Listing a show tells you it has some votes.
- **Anything per vote or per key appears in the response or a log.** That includes counts by day, first or last vote times, and key ids.
- **The controversial flag reaches the catalogue or a phone.** Making it public on the website is an administrator's choice there; the app never gets it.
- **A missing or wrong secret gets anything but a 401** with an empty body. A 404 or a timing difference isn't worth defending against here, but the body must never carry data.

## Design

### Endpoint

`GET /api/ratings/aggregates`, with `Authorization: Bearer <secret>`. The secret is `RATINGS_AGGREGATES_SECRET` in `.env`, compared with `hash_equals`. If it's empty or unset, the route returns 401 every time, so a missing setting fails closed. The route isn't rate limited; one secret holder calls it weekly.

```json
{
  "schema_version": 1,
  "generated_at": "2026-12-18T00:00:00Z",
  "floor": 5,
  "shows": [
    { "show_id": 1234, "votes": 12, "average": 3.92, "low": 2, "high": 8, "controversial": false }
  ]
}
```

- `votes` counts current votes only. A withdrawn vote (`stars` is `null`) doesn't count.
- `average` is the mean of `stars`, rounded to 2 decimal places, and always written with a decimal point (`5.0`, not `5`).
- `low` counts votes of 1 or 2, `high` counts votes of 4 or 5. A 3 counts in neither.
- `controversial` is `low * 100 >= percent * votes && high * 100 >= percent * votes`, in whole numbers.
- `floor` is the floor actually applied, so WordPress can see it.
- `shows` is sorted by `show_id`. A show that isn't listed has fewer than 5 votes, or none at all.

### Config

In `config/ratings.php`:

```php
// Fewest current votes a show needs before the aggregates list it. Never below 5.
'aggregates_floor' => max(5, (int) env('RATINGS_AGGREGATES_FLOOR', 5)),

// Percentage of votes at each end (1-2 and 4-5) that makes a show controversial.
'controversial_percent' => 30,
```

The floor can be raised from the environment but never lowered past 5. The percentage isn't read from the environment.

### Where the code goes

- `app/Http/Controllers/Ratings/AggregatesController.php`, next to `RatingController`.
- A small `App\Ratings\Aggregates` class that runs the query and applies the floor and the rule, so the tests can exercise it without HTTP.
- The route goes in `routes/api.php` with the other ratings routes. It has no session or cookies, like them.
- `docs/api/ratings-v1.md` gets an "Aggregates" section with the shape above.

## Website side (lwtv-underscores#757)

What WordPress does with the response. This is a request to that repo, not work here:

- A WP admin setting, "Minimum viewer ratings", default 10. Values below 5 save as 5, to match the PWA.
- At ingest, a show with `votes` at or above the setting gets `viewer_score = average` and `viewer_votes = votes`. Any other show gets `null` for both. That includes shows missing from the response, so a show that drops below the floor (after "Delete my data", say) loses its score.
- `controversial` is stored where editors can see it, and stays off public pages until an administrator makes it public for that show. It never goes into `/app/catalogue`.

A change to the setting reaches phones after the next ingest plus the next catalogue sync (up to a week plus 6 hours). That's fine for a threshold.

## Testing

- A show with 4 current votes isn't listed; with 5 it is.
- Withdrawn votes don't count toward `votes`, `average`, `low` or `high`.
- `RATINGS_AGGREGATES_FLOOR=2` still applies 5; `=12` applies 12.
- Controversial boundaries: 10 votes with 3 low and 3 high is controversial; 3 low and 2 high isn't; all 3s isn't.
- The average is rounded to 2 places.
- No secret, a wrong secret, or an unset `RATINGS_AGGREGATES_SECRET` gives a 401 with an empty body.
- The response keys are exactly the ones above, so a later change can't add per-key data unnoticed.
- No log line is written on a successful call.

## Open

- Nothing on the PWA side. The website's ingest schedule and editor UI are #757's to decide.
