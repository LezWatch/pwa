# LezWatch.TV PWA Roadmap

**Goal:** Build the LezWatch.TV filter app as one Laravel 13 app in Docker on Mika's server. It serves the PWA, syncs the catalogue from lezwatchtv.com, and will later host the ratings API in this same app.

**Address:** `https://pwa.lezwatchtv.com` serves the app, `/api/shows`, `/api/availability` and the staff admin (under a secret path).

**Privacy rule:** the server never receives a user's filters, watched list or ratings choices; it may receive yes/no flags that a feature was used. Filtering runs on the phone.

**Type:** a roadmap, not an implementation plan. Each item below gets its own spec and plan in `docs/superpowers/` when work starts.

## Decisions so far

- **It's a PWA, not an iOS app** (2026-11-24, recorded on #14). iOS Safari can delete a site's storage after about 7 days without use, unless the app is installed to the home screen. So the app:
  - asks for persistent storage (`navigator.storage.persist()`);
  - prompts people to add it to the home screen;
  - treats the encrypted backup (#12) as the safety net;
  - sends the user into guided setup when storage comes back empty, pointing at Backup > Import.
- **iOS 17 and later.** The anonymous key is Ed25519 only, with no P-256 fallback.
- **Meilisearch** (already installed at search.lezwatchtv.com) is for title search only, later. The catalogue stays on the phone.
- **The catalogue contract** is `docs/api/app-catalogue-v1.md`, agreed in 0.0.2. The samples are `tests/Fixtures/app/*.json`.

## Done

- **0.0.1** (#37): the Docker skeleton, CI, the staff admin with Google sign-in, the design screens and the risk gate.
- **0.0.2 "API Contract"** (#40): the agreed contract, the trigger levels (`low`, `med`, `high`) and the contract tests.
- **0.0.3 "Hardening"** (#41, #42): sync retries, trusted proxies and compose healthchecks.
- **0.0.4** (#43, #48): the on-device store (#13): settings, watched list, ratings, the anonymous key, encrypted backup and the panic wipe. Spec: `docs/superpowers/specs/2026-11-24-on-device-storage-design.md`.
- **0.0.5** (#49, #50, #51): the v2 catalogue sync. `lwtv:sync` reads `lwtv/v2/app/catalogue` and `/availability` (lwtv-underscores 8.1.0 and 8.1.1), checks each against the contract (`app/Catalogue/AppCatalogueContract.php`), skips an unchanged `data_version`, and refuses a response that shrinks sharply (`--force` accepts it once). `/api/shows` serves the contract's catalogue and `/api/availability` the availability file, both with ETags. Spec: `docs/superpowers/specs/2026-12-01-catalogue-v2-sync-design.md`.
- **0.0.6** (#53): the app shell and setup screens #3 to #6. The React app at `/`, built in a Node stage of the images, with the manifest, the offline service worker (`docs/runbooks/service-worker.md`), the update prompt, the install prompt and restore from backup. Spec: `docs/superpowers/specs/2026-12-02-app-shell-and-setup-design.md`.
  - Also in 0.0.6 (#55, #56): a merge into `production` deploys itself once CI passes, over an SSH key that can only start the deploy script. A failed deploy rolls back by itself (`docs/runbooks/deploy.md`).
- **0.0.7** (#58): deploys survive DreamHost's nightly firewall reset. (0.0.5 first reached production with 0.0.6.)
- **0.0.8** (#59, #61, #62): fixes from the first iPhone run of setup step 1. The services grid no longer scrolls the page sideways, at least one service is required, and the default country comes from the phone's time zone before its languages.
- **0.0.9** (#64 to #70): the results and filter screens, #7 and #8 (B1, B2, B3). Released 2026-12-03.
  - One home screen, B1 "Your Shows": filter chips, the queer-death switch, a two-column grid of shows, and the bottom nav. A5 isn't a separate screen (Mika, 2026-12-03).
  - Filtering, sorting and the B3 suggestions are pure functions in `resources/js/app/results/`, run on the phone. A suggestion is offered only when it would add shows, and none ever loosens the death or Black-star switches (Mika, 2026-12-03).
  - The filter sheet opens over Home. Back closes it through a same-address history entry, so no route, worker or Laravel change was needed.
  - Dropped from #7 and #8: the Settings nav item (back in 0.0.10), and the card's trope badge and score meter (B1's compact card instead, Mika, 2026-12-03).
  - Also in 0.0.9:
    - a service search in setup step 1;
    - "Powered by TMDB and JustWatch", with the TMDB link's language taken from the phone and the chosen country;
    - the staff admin on Bootstrap 6, with header links and Clear log;
    - the toaster favicon;
    - a sync that refuses clearly when migrations are pending.
  - Spec: `docs/superpowers/specs/2026-12-03-results-and-filters-design.md`. Plan: `docs/superpowers/plans/2026-12-03-results-and-filters.md`.
- **0.0.10 "Settings and Backup"** (#72 to #77): Settings and backup, #12 (C4). Released 2026-12-03.
  - **The Settings tab is back in the bottom nav** (Shows, Filters, Region, Settings), at `/settings`. Laravel and the service worker both serve the shell there.
    - The tab holds a Region and services row, with the same summary line as Shows. Region opened from there saves back to Settings.
    - It also holds Backup (Export and Import) and "Delete my data".
    - From Settings, Filters opens the filter sheet on Shows.
  - **Export** asks for the passphrase twice and downloads the encrypted file. **Import** replaces everything and asks before replacing a different rating key.
  - **"Delete my data" wipes this device only.** The ratings service doesn't exist yet, so the dialog doesn't mention the server (Mika, 2026-12-03).
    - It awaits `deleteServerData()` in `data.ts`, which resolves at once today, then calls `wipeEverything()`.
    - A tab still waiting on the delete shows "Close other LezWatch tabs to finish." after 3 seconds, then reloads to setup once the delete finishes.
  - **Fixed in the store:** `getOrCreateIdentity()` now rejects with `StoreWipedError` rather than resolve with a key a wipe destroyed: one this tab started, or another tab's wipe once it has reached this tab. A tab whose call settles just before the wipe reaches it is reloaded by `onWiped` instead.
  - **Carried from 0.0.9, fixed:** Region opened offline after setup shows Save mode, not "Step 1 of 4".
  - **The staff admin has a footer with the running version**, read from `package.json` through `config('app.version')`, once per deploy.
  - Also in 0.0.10: the admin sync dashboard redesigned around the app's health, and a refused sync accepted once from it, logged with who ran it.
  - Spec: `docs/superpowers/specs/2026-12-03-settings-and-backup-design.md`. Plan: `docs/superpowers/plans/2026-12-03-settings-and-backup.md`.
- **0.1.0 "Show detail"**: milestone [0.1.0](https://github.com/LezWatch/pwa/milestone/8). Released 2026-12-04.
  - **Results card and filters, #7** (#82, #88). The card's trope and score meter come back, reversing their 0.0.9 drop. Also new: a filter summary ("Has at least one of", "Hiding"), chips with a remove button, star and skull icons beside the name, and an on-air badge. "No warning listed" is gone: a show with no warning shows no warning line.
  - **Show detail, #9** (#87, #88). `/show/:id`, opened from each card and available offline, laid out like the card.
    - The viewer score card says "Not enough ratings yet" until #18 exists.
    - "Mark as watched" is a toggle. A watched show gets an inert "Rate this show" button until the rate sheet, #10.
    - #9 stays open for the real viewer score and the minimum rating count.
  - **Filter sheet follow-ups from the #8 audit:** #80, #81 and #83 to #86. #85 needs Mika's wording first.
  - **The admin footer links to the repo, #78** (#79).
  - **The service-worker kill switch, dry-run locally, #90,** because 0.1.0 adds an offline route. This is the ops chore below.
- **0.2.0 "Ratings service"**: milestone [0.2.0](https://github.com/LezWatch/pwa/milestone/9), #15, #16 and #19. Released 2026-12-04. It got its own release because it's the first time the server takes writes from phones (Mika, 2026-12-04). The stack and the key are decided (recorded on #15): this Laravel app, and the Ed25519 key from #13.
  - **Built:** the ratings service, with enroll (a proof-of-work puzzle and a signed key), vote and delete, per-address and per-key limits, and a client module in `resources/js/store/ratings.ts`. There is no voting UI yet; that is the rate sheet, #10. The API is in `docs/api/ratings-v1.md` and the logging policy in `docs/privacy/ratings.md`.
  - #19 is done: "Delete my data" now deletes your ratings from the server first (`deleteServerData()` in `resources/js/app/data.ts`, 5-second timeout), and offers "Delete from this phone only" if the server can't be reached. The delete dialog says it again, and #19 took over #12's last acceptance box.
  - **The CSP, #96, is done.** Every Laravel response carries a strict Content-Security-Policy, in before the key is stored on the device.
  - The host nginx chore below is done, and the deploy runbook (setup step 8) has a check for it.
- **0.3.0 "Rating on the phone"**: milestone [0.3.0](https://github.com/LezWatch/pwa/milestone/10). Released 2026-12-04.
  - **The rate sheet, #10, and the first-rating check, #11 and #17** (PR #111, faces in PR #126). "Rate this show" opens a sheet of five faces: Hate, Dislike, Meh, Like and Love. The vote goes out with the phone's anonymous key and can be changed any time. Before a phone's first vote, a one-time "Checking you're a real person" step solves the enrollment puzzle in the background, with Retry and Cancel if it fails.
    - The viewer score is the face nearest the average, with the number of ratings.
    - Un-marking a rated show as watched takes its vote back first, through the new `POST /api/ratings/withdraw` (`docs/api/ratings-v1.md`). If the server can't be reached, the show stays watched and rated.
  - **On-air shows first, #100** (PR #109). A "Show on-air first" switch in the filter sheet, on by default. Each group is still sorted by LWTV score.
  - **The toaster mark is the favicon, #101** (PR #110), with a real `favicon.ico` in the app and the staff admin.
  - **"Delete my data" follow-ups:** a tab that starts a delete tells the other tabs, which can't vote or re-enroll until it's done, #102 (PR #119). The dialog says why the server step failed, #103 (PR #124).
  - **Also in 0.3.0:**
    - the per-address rate limits count each IPv6 /64 as one address, #104 (PR #120);
    - CI fails if the build stops shipping the puzzle's worker, #105 (PR #125);
    - `php artisan test` runs with no `.env`, using a fixed test-only `APP_KEY`, #107 (PR #121).
  - Spec: `docs/superpowers/specs/2026-12-04-rating-faces-design.md`.
- **0.4.0 "Genre filter"**: milestone [0.4.0](https://github.com/LezWatch/pwa/milestone/11), planned in #112. Released 2026-12-07.
  - **Genres filter like tropes, #113** (PR #142). A new `genres` setting, Any / Include / Exclude per genre. A show needs one included genre and no excluded one, and has to pass the trope rule as well. A record or backup with no `genres` key loads as none picked, so `schema` stays 1.
  - **One term list for genres and tropes, #114** (PR #144). `ui/TermList.tsx` has a search, picks first and "Show all". The order is set when the list opens and doesn't move while it's on screen.
  - **Setup has five steps, #115** (PR #144). Genres is the new step 2, before Tropes. `/setup/5` needed a change to `routes/web.php` and the service worker's `SHELL_ROUTE`, so the PR needed `human-reviewed`.
  - **The filter sheet has sub-pages, #116** (PR #145). The main page has large Genres and Tropes buttons above the switches. Each opens a sub-page in the same sheet with the same draft. Back goes up one level.
  - **Home covers genres, #117** (PR #143). Genre chips, a "Genre is one of:" line in the summary, and "Clear included genres" and "Stop excluding {genre}" suggestions.
  - **Docs, #118** (PR #146). The phone check covers setup's Genres step and the sub-pages, with screenshots in `docs/design/checks/0.4.0/`. The fixture has three genres.
  - Also in 0.4.0 (PR #148): after a failed "Delete my data", focus moves to the new choices before they show. React 19, Vite 8.4.1, Vitest 5.1.2, google/auth 1.55.4, and laravel/framework 13.45.0 for its signed-URL and escaping fixes.
  - Spec: `docs/superpowers/specs/2026-12-04-genre-filter-design.md`, with an as-built note.

## Next, in order

- [ ] **Later (1.0.0):** the rate sheet (#10), the first-rating check (#11, #17, mechanism not chosen), and the aggregates endpoint (#18) that #9's viewer score reads.

## Server and ops chores

- [x] **Host nginx:** send `X-Forwarded-For $proxy_add_x_forwarded_for` and `X-Forwarded-Proto $scheme` (README, "Run on a server"). Until it does, 0.0.3's trusted-proxy fix has no effect. Live and checked 2026-12-04: Laravel resolves the forwarded client address and HTTPS.
- [ ] **Dry-run the service-worker kill switch** (`docs/runbooks/service-worker.md`), so it's known to work before it's needed. Tracked as #90 in 0.1.0.

## Known gaps (from the 0.0.5 review, not scheduled)

- An empty dictionary in a field WordPress adds later is served as `[]`, not `{}` (`SnapshotBody` knows only schema 1's dictionaries).
- A fix to `SnapshotBody` reaches stored files only when WordPress's `data_version` next changes.
- A run that stored a new catalogue and then failed on availability reports only the failure.
- Every API request, even a 304, reads the whole stored file from SQLite.
- A comma or leading quote in a `data_version` would break ETag matching. WordPress sends hex today.

## Open questions

- **lwtv-underscores#755:** who maintains the services and region lists.

## Deferred by Mika

**The risk gate's gaps** (`docs/runbooks/risk-gate.md`). Don't push these; mention them only if the gate comes up.
- A PR can fake `risk-tier` by name.
- Agents using her login can add `human-reviewed`.
- The `base_ref_changed` reset is live but has never been seen working.

The `lezwatch-agents` App (`docs/plans/2026-11-24-agent-github-app.md`) would close the second gap. It's on hold.

## Working notes

**Releases:**
- Cut `release/x.y.z` from `production` and PR work into it. Release branches require no checks.
- Run the `lwtv-release` skill on the release branch.
- If a Dependabot PR merges into `production` while a release is open, the release's `package-lock.json` conflicts. Merge `production` into the release branch, keep production's lockfile, and run `npm version <x.y.z> --no-git-tag-version --allow-same-version` to put the version back.
- Mika adds `human-reviewed` and merges.
- Milestones: the title is the version, and the description is a short name ("API Contract", "Hardening").

**Tests:**
- The sync runs fine on the host against the live routes with a throwaway database: `DB_CONNECTION=sqlite DB_DATABASE=<scratch>.sqlite php artisan migrate --force && … php artisan lwtv:sync`. It only reads from lezwatchtv.com.
- Run tests on the host only, never inside the app container.
- Don't run `npm run build`: it rebuilds Docker. Use `npm run build:assets`, `npm test` and `npm run typecheck`.
- A stale `vendor/` in a worktree fails the admin tests. Run `composer install` before trusting a red run.
- `Sleep::fake()` with `Http::retry()` makes retry tests fast, and `Sleep::assertSequence` checks the backoff.

**Live stack:**
- To test compose changes without touching its code or secrets:
  `docker compose -f <worktree>/compose.yaml --project-directory /Users/ipstenu/Development/lezwatch/pwa up -d --no-build`
- When only `depends_on` changes, `scheduler` needs `--force-recreate scheduler`.

**Shell and GitHub:**
- zsh doesn't word-split variables and fails on an unquoted `?` in a URL. Write flags out, and quote API paths.
- There's no `timeout` command on this Mac. Use a bounded loop.
- `gh event listen` returns 403 on this account. Ask Mika to say when a PR merges.
- Check claims about the WordPress side against the lwtv-underscores source at `/Users/ipstenu/Development/lezwatch/lwtv-underscores/plugins/lwtv-plugin/php`.
