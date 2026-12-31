# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.1] - 2026-12-31

### Added

- Add a light "Rate it" link under "Liked" on This week's On air cards, for liked shows you haven't rated (#249). It opens the show with Rate this show focused, and Back returns to the same card.

### Changed

- Say "Streams any time", with a play mark, for streaming drops on This week, instead of "All day" (#247). Broadcasts with no airtime still say "All day". This uses the airing's new `all_day_reason`, sent from LezWatch.TV 8.4.1 and documented in the app catalogue contract (#269). A catalogue from before then reads every all-day entry as "All day".
- Show all-day times on This week as a filled chip, so they no longer look like a time slot (#247).
- Label your rating's face "You" on On air cards, beside the LWTV label on the score, so it doesn't read as part of LWTV's score (#245).
- Start "Other shows on your services" at Tonight with "Nothing new on tonight." when nothing in it airs today but something does later in the week (#248).
- Label the `tonight` usage flag "Used This week" in the admin usage view (#264). The flag's key stays `tonight`.

### Fixed

- Stop the bottom bar's first tab wrapping onto two lines on a phone with larger text (#267). It's now called "On Now". The screen is still called This week.

## [1.3.0] - 2026-12-31

### Added

- Add the watch list's storage, for the shows you're keeping up with (#251). It's its own mark: adding a show never changes Watched, Liked or a rating. Adding a show clears Not for me, and marking a show Not for me takes it off the list. The list stays on the phone: it's never sent to the server or counted in the usage counts.
- Carry the watch list in backups, in a new optional field, so the backup format stays at version 1 (#251). Importing a backup replaces the phone's watch list, and a backup made before the watch list leaves it empty.
- Add to watch list from a show's page (#252). The button sits above Mark as watched, since you can follow a show before you've watched it. Once pressed it reads "On your watch list" with a check, in green, and the line under it says your watch list shows come first on This week. Adding a show clears Not for me, and Not for me takes it back off.
- Lead the first screen with "Your shows on air this week" (#253): every airing of a show on your watch list, by day, on whatever service it's on, with a light pink card. With an empty list it reads "Add shows to your watch list to see them here first.", and when none of your shows air, "None of your shows air this week."
- Show a "We've moved" notice on the old address, `pwa.lezwatchtv.com`, once setup is finished (#259). Its How to move sheet walks through saving a backup, opening `lezwatchtv.app` and adding it to the Home Screen again, then restoring the backup. A browser keeps each address's data apart, so nothing comes across by itself. Before setup is finished, the old address goes straight to the new one.

### Changed

- Move the app to `https://lezwatchtv.app` (#255). `pwa.lezwatchtv.com` will redirect there once the move notice has been up for at least four weeks.
- Say up front that the Genres and Tropes setup steps are optional (#250). Each opens "Optional. Pick nothing to see every genre." and says it can be changed any time in Filters. With nothing picked, the footer reads "Showing every genre" and the button "Continue with every genre". The Stars step also says it can be changed in Filters.
- Limit the rest of the week's airings to "Other shows on your services", after the mood choices (#253). A show counts if it streams on one of your services or has a TV station, so a network show stays in. Watch list and Not for me shows are left out. With nothing left it reads "Nothing else on your services this week."
- Rename the Tonight screen to This week (#254): its heading, the bottom bar tab, and the back links from a show and from Something new and A comfort rewatch. The first day still reads "Tonight · …", and the addresses stay the same. Help's entry becomes "What is "This week" for?" and covers the watch list and Other shows.

### Fixed

- Draw every sheet and dialog above setup's Continue bar and the bottom nav (#256). On a fresh install, the restore sheet's Restore button couldn't be tapped.

## [1.2.1] - 2026-12-31

### Added

- Show the LWTV score on each On air this week card, in a ring that fills to the score and runs red to green (#238). A show with no score gets an empty ring with a dash.
- Show your mark on each On air card (#238). A rated show shows its rating face, an unrated show you liked shows "Liked", and a Not for me show gets a muted card with a "Not for me" pill.
- Add Help entries on installing the app, the circle scores, and the difference between liking a show and rating it.

### Changed

- Rework Help as questions and answers, in a new order, with a shorter data retention entry and a link to LezWatch.TV's feedback form (#237).

## [1.2.0] - 2026-12-30

### Added

- Add Tonight as the app's first screen (#231, #233). It offers three choices, Something new, A comfort rewatch and Surprise me, all worked out on the phone from your liked and watched shows and your filters. Not for me shows are never offered. Back returns to the same place on each Tonight screen, and Help explains Tonight.
- Add On air this week to Tonight (#231). It lists the coming days' episodes by the phone's own days, marks premieres, and says "Also on …" when a show streams on one of your services.
- Add a weekly `tonight` usage flag, listed in the privacy doc and the admin usage view (#231).

### Changed

- Move the Shows list to its own tab at `/shows`. The bottom bar now has five tabs: Tonight, Shows, Filters, Settings and Help (#231). Finishing setup lands on Tonight.
- Weigh shared tropes in More like this by their LezWatch.TV category (#230). Good tropes count for more, bad and ploy tropes count for less and never make a show "like this" on their own, and "None!" no longer counts. Editors can move a trope between categories on LezWatch.TV and the ranking follows on the next sync.
- Require the airing list and a category on every trope in the app catalogue, so a bad entry fails the sync instead of reaching phones (#229). This needs LezWatch.TV 8.3.0. A catalogue cached before 1.2.0 reads as nothing airing and every trope as `na` until the next sync.

## [1.1.0] - 2026-12-29

### Added

- Add "Liked it" and "Not for me" to the show page (#209). Liked shows stay on the phone and never count towards public viewer scores. Not for me shows are left out of the show list and suggestions, the Hiding line counts them, and Settings lists them with an undo. Both go into backups.
- Add title search on the phone, opened from Your Shows (#210). It matches show titles and term names on the device and says why the list leaves a result out.
- Add a "Shows you've loved" setup step (#211, #212). It shows Shows We Love first with search above it, and the picks are saved as Liked marks on the phone. It can be opened again from Settings.
- Add "More like this" to the show page (#213). It ranks shows on the device against the show and what you've liked, and the death trope counts for less.

### Changed

- Raise the phone's local database to version 2. Close and reopen the app once after updating.
- Say in setup that liked shows and the Not for me list stay on the phone (#226).
- Update dependencies (#225): laravel/framework 13.49.0, laravel/pao 1.1.7, nunomaduro/collision 8.10.0, league/commonmark 2.12.1, Vite 8.4.6, @vitejs/plugin-react 6.4.0, laravel-vite-plugin 3.2.2, @laravel/multiplex 0.4.6 and @types/react 19.3.4. CI uses the OSV-Scanner workflows 2.8.1.

## [1.0.0] - 2026-12-21

### Added

- Add "Only shows I've rated" to the filters (#192). It lists every show this device has rated, newest rating first, with your rating's face on each card, whatever your other filters say. Those filters are paused, not changed, and come back when you turn it off. Ratings are read on the phone only, as before.
- Add `GET /api/ratings/aggregates` for LezWatch.TV's weekly viewer score ingest (#18). It returns, per show, the number of current votes, the average, how many votes are at each end of the scale, and whether viewers are split (at least 30% at each end). It needs the `RATINGS_AGGREGATES_SECRET` bearer token and refuses every request while that is empty. A show with fewer than 5 votes is never listed, and nothing per key or per vote is returned or logged.

## [0.6.4] - 2026-12-21

### Changed

- Update dependencies: laravel/framework 13.48.0, google/auth 1.56.1, laravel/pint 1.33.0, TypeScript 7.1.2, Vite 8.4.4, jsdom 31.3.0, @floating-ui/dom 1.8.1 and @fontsource/oswald 5.3.1. CI uses shivammathur/setup-php 2.41.0 and the OSV-Scanner workflows 2.8.0.

## [0.6.3] - 2026-12-21

### Security

- Update phpseclib/phpseclib to 4.0.5, which closes 13 advisories published on 2026-12-21. Production CI's `composer audit` flagged them and blocked the 0.6.2 deploy. Laravel Socialite pulls the package in, and the app doesn't call it directly.

## [0.6.2] - 2026-12-18

### Changed

- Keep every Symfony package on the 7.4 long-term-support line. Nine of them (clock, css-selector, event-dispatcher, finder, process, string, translation, uid and var-dumper) had drifted to 8.0, which no longer gets fixes. `composer.json` now has a `conflict` entry that stops Composer and Dependabot from moving any Symfony component to 8.x until it is lifted, ideally for 8.4 LTS in November 2027. The installed packages need PHP 8.3 again, matching `composer.json`.

## [0.6.1] - 2026-12-18

### Security

- Update guzzlehttp/guzzle to 8.8.1 and symfony/http-foundation, http-kernel, mailer, mime, routing and error-handler to 7.4.27, which closes 26 advisories, including request parameters and query strings that PHP and Symfony read differently, multipart uploads that create unexpected files, and exceptions logged in full. symfony/error-handler moves from 8.0 to the 7.4 long-term line, since 8.0 has no fix.

## [0.6.0] - 2026-12-11

### Added

- Add a "Recently added first" list order, for the shows that most recently reached LezWatch.TV. Shows with no date go last, and ties keep the best-match order. It appears once LezWatch.TV sends the dates; until then it stays hidden, and a saved or restored choice of it falls back to the default order.
- Accept an `added` date on each show in the catalogue (ISO 8601 UTC, or `null` when there's none). It stays schema 1, and the sync passes it on to phones as sent.

### Changed

- The app catalogue contract now requires `added` on every show, now that LezWatch.TV always sends it (as `null` when a show has no date). A catalogue missing it is refused, and the app keeps showing the last good catalogue. It stays on schema 1, and catalogues the app cached before 0.6.0 still read as no date, so "Recently added" stays hidden for them.

### Security

- Update laravel/framework to 13.46.0, which closes an open redirect, operator injection in `whereRelation`, memory exhaustion in validation messages, and unchecked `X-Forwarded-Prefix` values from trusted proxies.

## [0.5.1] - 2026-12-09

### Added

- Ask to install the app first, before Region, with a Skip button. On iPhone and iPad it shows the Add to Home Screen steps and explains that choices made in Safari don't carry over to the Home Screen app. On Android and desktop Chrome or Edge, Install opens the browser's own prompt. Installed apps, browsers that can't install, and people who already finished setup or skipped it before don't see it.
- Add Send anonymous usage counts to Settings, off until you turn it on. When it's on, your phone sends a count once a week (the app version, whether it's on your Home Screen, and which features you used) and, at most once a day, the kinds of errors it hit. It never sends what you picked, watched or rated, or any error text. Turning it off stops it and clears anything waiting to be sent.
- Count usage pings and error kinds on the server as totals only, with nothing that tells one phone from another. Daily error totals are deleted after 180 days.
- Add a Usage page to the staff dashboard: active phones, the share installed, versions and features for the last 12 weeks, and error kinds per version for the last 14 days.
- Credit TMDB and JustWatch for where shows are available, in a new Help section.
- Add a Usage counts section to Help, with how to turn it off.
- Give the web app manifest an `id` of `/`, so installed apps keep their identity.

### Changed

- Remove the "Keep your choices" sheet at the end of setup on iPhone and iPad, since the install question now comes first.
- Show a gear for Settings in the bottom bar, instead of sliders that looked like Filters.
- Link the privacy notes, in Help and Settings, to their new address on LezWatch.TV.
- Link Help to the app's code on GitHub, and say "device" instead of "phone" in Help's data notes.
- `npm run build` now builds the app's assets before rebuilding the Docker images, so a local stack no longer serves old assets.

### Security

- Keep `/api/usage` out of the app's and the host's web server access logs, as with ratings.

## [0.5.0] - 2026-12-09

### Added

- Show a green check by the title of every show you've marked as watched, on its card and on the show screen. Screen readers hear "Watched", or "Watched and rated" for a show you've rated.
- Link each show screen to the show's page on LezWatch.TV with "Read more on LezWatch.TV". It opens in your browser, and only lezwatchtv.com addresses are linked.
- Add a Help screen: what the app is, who made it, what data it keeps, what ratings are for, and how to send feedback. Feedback goes to an anonymous form on LezWatch.TV, where name and email are optional. The screen shows the app version to mention.
- Choose a list order: Best match, Best match with on-air shows first (the default, as before), Newest show first or Oldest show first. Shows with no year go last.
- Hide shows you've watched, or shows you rated Meh or lower. The two new switches and the queer-death switch are under one "Hiding:" line on Home that opens to show them, and in the filter sheet's new Hide group.
- When nothing matches, suggest showing watched or Meh-or-lower shows again, but only when that would bring shows back.

### Changed

- Replace the Region button in the bottom bar with Help. Region and services are still in Settings.
- Older saved settings and backups keep their list order. On-air first, on or not set, stays on-air first, and off becomes Best match.
- The filter summary no longer has a "Hiding:" line, since the Hiding line on Home shows it.
- Export a backup now warns that the file holds your rating key, so anyone with the file and its passphrase could rate as you.

### Security

- Store the dates a rating key was added and a rating was last changed as the day only, not the exact time, so they can't be matched against web server logs. Ratings already stored are rounded too.

## [0.4.2] - 2026-12-09

### Changed

- The app catalogue contract now requires `seasons` and `we_love` on every show, now that LezWatch.TV always sends them. A catalogue missing either one is refused, and the app keeps showing the last good catalogue. It stays on schema 1, and catalogues the app cached before 0.4.1 still read as no season count and not loved.

## [0.4.1] - 2026-12-07

### Added

- Show how many seasons a show has on the card and show screen meta line, for example "2019 · 3 seasons · Series". Shows with one season say "1 season", and shows with no season count leave it out.
- Mark a Show We Love with a pink heart by its title, after the star, on the card and the show screen.
- Add the `seasons` and `we_love` show fields to the app catalogue contract. It stays on schema 1. Catalogues without them, including ones the app cached before this release, read as no season count and not loved.

### Changed

- Build the app's assets on Node 26, in the Docker image and in CI.
- Update actions/setup-node to 7.2.0.
- Add 0.3.0 to the roadmap and move every shipped release to Done.

### Fixed

- When restoring a backup with a different rating key, focus moves to "Replace key" as soon as the question appears, instead of briefly landing on the page.
- In the rating sheet, each new view's heading takes focus as soon as the view appears, so screen reader users hear where they are right away.

## [0.4.0] - 2026-12-07

### Added

- Filter by genre. Each genre is Any, Include or Exclude, the same way as tropes. A show needs at least one of your included genres, and any excluded genre hides it. Genres and tropes are checked separately, so a show has to pass both.
- Add a "Choose your genres" step to setup, before Tropes. Setup now has five steps. People who already finished setup aren't sent back through it, and they find genres in the filter sheet.
- Show a chip on Home for each included or excluded genre, before the trope chips. The filter summary gets a "Genre is one of:" line, and excluded genres join "Hiding:".
- When nothing matches, suggest "Clear included genres" or "Stop excluding {genre}", but only when doing so would bring back shows.

### Changed

- Split the filter sheet into a main page and two sub-pages. The main page starts with large Genres and Tropes buttons that sum up your picks, then the list order, safety and stars settings. Each button opens a page with a searchable list, with your picks first. Back, Escape and the "Filters" button return to the main page and keep your changes. Closing the sheet from a sub-page leaves nothing behind in history.
- Setup's Tropes step uses the same searchable list, with your picks listed first.
- Older saved settings and backups with no genres load as "no genres picked".
- Update React to 19, Vite to 8.4.1, Vitest to 5.1.2 and google/auth to 1.55.4.

### Fixed

- After a failed "Delete my data", focus moves to the new choices before they're shown, so keyboard and screen reader users land on them straight away.

### Security

- Update laravel/framework to 13.45.0, which stops an expired temporary signed URL from still being accepted and closes a way to get around escaping.

## [0.3.0] - 2026-12-04

### Added

- Rate a show you've watched. "Rate this show" opens a sheet with five faces, Hate, Dislike, Meh, Like and Love, and Save. The vote goes to the server with this phone's anonymous key and no name or email. You can change it any time, and the show screen then says "You rated {show} as Like".
- Run a one-time "Checking you're a real person" step before a phone's first rating is sent. It solves the enrollment puzzle in the background. If it fails, Retry sends the same rating again, and Cancel stops it before anything is sent.
- Show the viewer score as the face nearest the average, with the number of ratings.
- Add a "Show on-air first" switch to the filter sheet, on by default. On-air shows come first in the results, each group still sorted by LWTV score. Reset turns it back on.
- Add `POST /api/ratings/withdraw`, which takes back one show's vote. The details are in `docs/api/ratings-v1.md`.
- Add a CI check that fails if the build stops shipping the puzzle's worker, or the service worker stops caching it.

### Changed

- Un-marking a rated show as watched takes its vote back from the server before the phone forgets it, so the score never counts a rating you removed. If the server can't be reached, the show stays watched and rated.
- "Delete my data" now says why the server step failed: it couldn't confirm the delete, it couldn't delete right now so try again in a minute, or retrying won't help. In that last case it offers only "Delete from this phone only".
- Use the toaster mark as the favicon, with a real `favicon.ico` and 16px and 32px icons in the app and the staff admin.

### Fixed

- A tab that starts "Delete my data" now tells your other open tabs. They can't vote or re-enroll until the delete is done, so no vote is left on the server after the phone is wiped.
- `php artisan test` now runs in a checkout with no `.env`, using a fixed test-only `APP_KEY`.

### Security

- The per-address rate limits count each IPv6 /64 as one address, so rotating addresses inside one network no longer gets around them.

## [0.2.0] - 2026-12-04

### Added

- Add the anonymous ratings API: `GET /api/enroll/challenge`, `POST /api/enroll`, `POST /api/ratings` and `DELETE /api/ratings`. A phone enrolls its public key after solving a small puzzle, signs each vote with its private key, and can delete its key and every vote it signed. Votes are limited per address and per key, and the ratings paths are left out of the app nginx's access log. The details are in `docs/api/ratings-v1.md` and `docs/privacy/ratings.md`. There is no voting screen yet.
- Add a check to the deploy runbook that the host nginx sets `X-Forwarded-For` itself, so a forged header can't get around the per-address limits.

### Changed

- "Delete my data" now deletes your ratings from the server first. If the server can't be reached, nothing is wiped, and you can try again or choose "Delete from this phone only".
- Database backups made by a deploy leave out the rate-limit counters, and a deploy removes any temporary backup an earlier deploy left behind.

### Security

- Send a strict Content-Security-Policy on every response Laravel makes: the app shell, `/sw.js`, the API and the staff admin. Scripts, styles, fetches and workers come only from this site, and nothing inline or remote is allowed. This goes in before the ratings key is stored on the device, so no injected script can read it. Set `CSP_REPORT_ONLY=true` to report violations without blocking them.
- The app's own nginx no longer writes client addresses to its access log.

## [0.1.0] - 2026-12-04

### Added

- Open a show from Home: each card is now a link to `/show/<id>`, which also opens offline. The show screen has the title, the same details as the card, and the LWTV score meter, with N/A when a show has no score.
- Show a trope and the LWTV score meter on each Home card again, with N/A when a show has no score.
- Show a star icon in the tier's color beside the name of a starred show, a skull when a queer character dies, and an "on-air" badge on the year line of shows still on the air. The show screen matches the card.
- Add a summary under the filter chips on Home: "Has at least one of" the included tropes, and "Hiding" the excluded tropes, queer character deaths and warning levels.
- Add a remove button to each filter chip. Removing a filter saves at once, and the chip's label still opens the filter sheet.
- Add a GitHub icon to the footer of every staff admin page, linking to the app's code.
- Show a viewer score card on the show screen, apart from the LWTV score, with a popcorn icon. It says "Not enough ratings yet" until the server sends viewer scores.
- Add "Mark as watched" to the show screen. It is kept on this device, and backup and "Delete my data" already cover the watched list. Unwatched shows say "Mark this show as watched to rate it." Watched shows show a "Rate this show" button that does nothing yet, with the note "Rating comes in a later update."
- Show a friendly "We can't find that show" screen, with a way back, for a show that isn't in the list on this device.
- When "Hide shows where a queer character dies" is the only thing hiding your shows, "No shows match yet" now says so and points to the switch. The app still never turns the switch off for you.
- Add a drag handle to the top of the filter sheet. Drag it down to close the sheet without saving, the same as Back. Escape and the close button still work.

### Changed

- Leave out the warning line on cards and the show screen when a show has no trigger warning, instead of writing "No warning listed".
- On the Home cards, put the score number above a full-width bar, so "95 / 100" is no longer cut off on a phone. The show screen keeps the score on one row.
- Back from a show returns to the list with the same number of shows loaded, the same scroll position, and focus on the card you opened.

### Fixed

- On a phone, the filter sheet's title, Reset and close button stay at the top while you scroll the filters. The "Show N Shows" button now spans the sheet and is at least 44px tall.
- While the filter sheet is open, screen readers and the keyboard can't reach the page behind it. Closing the sheet still returns focus to the button that opened it.
- The filter sheet now saves your filters the same way setup does. It drops tropes the show list no longer has, and turns "Show Black-star shows" off when there are no Black-star shows.

## [0.0.10] - 2026-12-03

### Added

- Add a Settings tab to the bottom nav, at `/settings`, which also opens offline. It shows your region and services, and Region opened from there returns to Settings on Save.
- Export an encrypted backup from Settings with a passphrase, and restore one on this device. Restoring asks first before it replaces a different rating key.
- Add "Delete my data" to Settings. It removes your filters, watched list and ratings from this device after a confirmation, then starts setup again.
- Show the app version in a plum footer on every staff admin page, with an "Open an issue" link that fills in the version, the page and the newest sync run. The link never includes the admin path or the signed-in email.
- Let staff accept a sync that was refused for shrinking the catalogue, once, from the admin dashboard, after a confirmation that states the numbers. Each forced sync is logged with who ran it.

### Changed

- Redesign the admin sync dashboard around the app's health: a status box (all good, needs a look, stalled, or no syncs yet), tiles for the shows served and the last stored catalogue and availability, a 7-day strip of runs, and a run log that says what each run did and how long it took.
- Explain a sync refused for shrinking in plain words, with the numbers, such as "The new catalogue has 1,180 shows, down from 2,266."
- Mark the current bottom nav item with a bar as well as its color.

### Fixed

- Show Save mode, not "Step 1 of 4", when Region is opened offline after setup.
- Stop a tab from getting back a rating key that a wipe in another tab has destroyed.

## [0.0.9] - 2026-12-03

### Added

- Show your shows on Home: the shows you can stream on your services in your country, sorted by LWTV score, in a two-column grid of compact cards, 40 at a time with "Show more". Filter chips, the "Hide shows where a queer character dies" switch and a bottom nav (Shows, Filters, Region) sit around it.
- Add the filter sheet over Home. It edits a draft with a live "Show N Shows" count, and only that button saves; closing it any other way, including the back gesture, throws the draft away.
- When nothing matches, explain what is filtering and offer up to three loosenings that would add shows. None turns off the death or Black-star switches.
- Add a search for streaming services in setup step 1. It matches every service, including ones outside the chosen country's list, and keeps picks a search hides.
- Add PWA and LWTV links to the staff admin header, and a "Clear log" button for the sync log that keeps the newest success and any run still in progress.

### Changed

- Credit "Powered by TMDB and JustWatch" under the services grid. The TMDB link's language follows the phone's language and the chosen country (`en-US` by default).
- Style the staff admin with Bootstrap 6 and Bootstrap Icons, bundled into `/build/` with no CDN. The service worker now precaches only what the app loads, not the admin's files.
- Use the LezWatch.TV toaster as the favicon for the app and the admin, cached for offline use.
- After setup, Region opens from the nav with a "Save" button and no step bar.

### Fixed

- Refuse a sync with a clear error, naming the pending migrations, instead of failing with "no such table".

## [0.0.8] - 2026-12-03

### Changed

- Require at least one streaming service in setup step 1. Continue stays disabled until a country and a service are chosen, and choosing no service no longer saves "all services".
- Default the country in setup from the phone's time zone first, then from each preferred language. An iPhone set to English (US) in Canada now starts on Canada. Both are read on the phone only.

### Fixed

- Stop the services grid in setup step 1 from scrolling the page sideways on iPhone at large text sizes. Long service names now wrap, and the grid drops to one column when two don't fit.

## [0.0.7] - 2026-12-03

### Changed

- Document, in the deploy runbook's one-time setup, how to keep Docker working through DreamHost's nightly firewall reset: turn on `live-restore`, and add a check at 04:05 that restarts Docker if its iptables chains are gone. The runbook also says to turn on SSH for the DreamHost user as well as the server, and to always use `docker compose -f compose.yaml` on the server. It adds troubleshooting entries for both problems.

## [0.0.6] - 2026-12-02

### Added

- Add the app shell at `/`: a React and TypeScript app on the LezWatch.TV design system, with its web app manifest and icons.
- Add four setup steps (region, services, tropes, and safety and stars), with a restore-from-backup link on the first step and an install prompt for the home screen.
- Add an offline service worker at `/sw.js`, so the app and the show list open with no signal, and an update prompt ("A new version is ready.") that reloads into the new version when asked.
- Build the app's assets in a Node stage of the Docker images, and check in CI that the built files name no outside URL and that only `data.ts` makes requests.
- Deploy `production` to the server automatically once CI passes, over an SSH key that can only start the deploy script. Each deploy backs up the database, checks the new version answers, and rolls back on its own if it doesn't. `docs/runbooks/deploy.md` covers the setup, deploying by hand and rolling back.

### Removed

- Remove Tailwind and the Blade show list that `/` used to serve.

## [0.0.5] - 2026-12-01

### Added

- Sync the catalogue and streaming availability from LezWatch.TV's app routes (`lwtv/v2/app/catalogue` and `/availability`), in place of `lwtv/v1/list/shows`.
- Serve availability at `/api/availability`. It and `/api/shows` send an ETag, so a phone downloads a file only when it changed.
- Refuse a response that breaks the contract, a catalogue that is empty or more than 10% smaller, or an availability file that is empty or mostly unknown shows, and keep the last good copy. `lwtv:sync --force` accepts one once.

### Changed

- `/api/shows` now returns the catalogue in the agreed contract's shape, with term dictionaries and full show records.
- Say in the sync summary when a route was unchanged, and show each run's route versions in the admin sync log.
- Use `https://pwa.lezwatchtv.com` as the app's address.
- Update Vite to 8.4.0.

## [0.0.4] - 2026-12-01

### Added

- Add the on-device store: settings, the watched list, ratings and an anonymous Ed25519 key, kept in IndexedDB on the phone and never sent to the server.
- Add an encrypted backup export, and an all-or-nothing import that warns before replacing the device's key.
- Add a panic wipe that clears the store in every open tab.
- Add TypeScript and Vitest, with `npm test` and `npm run typecheck`, run in CI.

### Changed

- Update PHP to 8.6, nginx to 1.31 and Laravel to 13.44.1.

## [0.0.3] - 2026-11-24

### Added

- Add container healthchecks. The scheduler and web containers now wait for a healthy app, so the first sync can't run before the migrations.

### Fixed

- Retry a catalogue fetch after a dropped connection, a server error or rate limiting, instead of losing the whole six-hour sync.
- See each visitor's real IP and HTTPS behind the host nginx, and only believe forwarded headers from private proxies.

## [0.0.2] - 2026-11-24

### Added

- Add tests that hold the catalogue and availability sample files to the API contract, and list every way a response breaks it.
- Add an `.nvmrc` so local work uses Node 22, like CI.

### Changed

- Agree the catalogue API contract (v1). Trigger levels are now `low`, `med` and `high`, read the same way the show page reads them.
- Require term dictionaries to list only the terms the shows use.
- Tell people to run the tests on the host, and explain why not inside the container.

## [0.0.1] - 2026-11-24

### Added

- Add the Laravel app on a Docker stack (PHP-FPM, nginx and a scheduler) on port 8069, with SQLite on its own volume and a `lwtv.local` override for local work.
- Sync shows from LezWatch.TV's `lwtv/v1/list/shows` every six hours, and serve them as a page and at `/api/shows`.
- Add npm scripts to build, start, restart and stop the stack, and to install dependencies.
- Add a staff admin with Google sign-in limited to one Google Group, a log of every sync run, and a "Sync now" button.
- Add the 15 filter app design screens and link them from their issues.
- Add the draft catalogue API contract for `lwtv/v2/app/catalogue` and `lwtv/v2/app/availability`, with sample responses.
- Add CI: PHPUnit, Pint, lockfile checks, a Docker build, and a security job (Composer and npm audits, gitleaks).
- Add OSV scans on pull requests and on a schedule, plus Dependabot.
- Add the risk gate: high-risk pull requests can't merge until a listed human labels them `human-reviewed`, and unlisted paths count as high risk.
- Add the `lwtv-release` skill for cutting release pull requests.

### Fixed

- Stop test runs inside the container from wiping the live database.
- Stop public pages from setting cookies.
- Make admin sign-in work behind the proxy and on any Workspace edition.
- Treat a busy SQLite lock as a sync already running, and count stalled runs as failures.
- Stop the container with instructions when `vendor/` is missing.
