# App Shell and Guided Setup

**Release:** 0.0.6 "App Shell and Setup"
**Issues:** #3 (A1), #4 (A2), #5 (A3), #6 (A4), plus a new issue for the shell.
**Builds on:** the on-device store (`resources/js/store/`, 0.0.4) and the v2 catalogue routes (`/api/shows`, `/api/availability`, 0.0.5).

## Intent

Until now `/` has served a plain Blade list of show titles, and there is no app. This release builds the app itself at `https://pwa.lezwatchtv.com`: something a person can open, set up in four steps, and install on their home screen. Then it works without a signal.

It matters now because every later screen (results, filters, show detail, settings, rating) sits inside this shell. It also matters because the PWA decision rests on two things only the shell can do: ask iOS to keep the data, and get the app onto the home screen.

## Goals

- `/` serves a React app that loads quickly on a phone and matches the LezWatch.TV design system.
- First run walks through A1 to A4 and saves every choice to the on-device store.
- A returning person with `setupComplete` goes straight to a home screen (a placeholder until #7).
- The app installs to the home screen and opens full screen, with its own name, icon and colours.
- After one visit, the app and the last catalogue and availability open with no network.
- Before any choice, where it helps, setup asks the person to install first (changed in 0.5.1, #168). At the end of setup, the app asks for persistent storage.
- Someone whose storage came back empty can restore from a backup before setting up again.

## Non-goals

- Filtering and the results list (#7), the filter sheet and empty state (#8), show detail (#9), rating (#10, #11) and the settings screen (#12). The home screen here only proves the routing.
- Dark mode. It isn't designed yet, so the app is light only.
- Search through Meilisearch.
- Push notifications, background sync, or any server-side record of who installed the app.

## Anti-goals

These would make the release a failure even if it worked.

- **The server learns a person's choices.** No filter, region, service, trope or star choice leaves the phone: not in a URL, a header, a cookie, an analytics call or a log line. The app's own requests are `GET /api/shows` and `GET /api/availability`, with nothing added.
- **Any third-party request.** No Google Fonts, no CDN, no analytics or error reporting. Everything comes from `pwa.lezwatchtv.com`.
- **A cookie on the public pages.** `/`, `/setup/*`, `/sw.js`, the manifest and `/api/*` set no cookies, as today.
- **A service worker that traps people on an old version**, or one that serves a stale app forever after a bad deploy.
- **The design drifts from LezWatch.TV.** Hand-rolled buttons, cards, fields or alerts where the design system has one.

## Constraints

- **Platform:** iOS 17 and later in Safari and installed to the home screen; the current Chrome, Firefox and Safari on desktop.
- **Layout:** each screen is designed at 390x844. On wider screens the app is a centred column, `max-width: 30rem`. Sizing is in rem, touch targets are at least 44px, and controls are real `<button>`, `<a>` and form elements with accessible names. Status is never shown by colour alone, and no emoji are used.
- **Design system:** `docs/design/system/` is the only copy. The app imports `tokens.css`, `components/bundle.css` and `components/bundle.js` from there, and doesn't copy them.
- **Store:** screens import only from `resources/js/store/index.ts`. `Settings` already has every field setup needs, so this release adds no store schema change.
- **Tests:** Vitest on the host. Never in the app container, and never `npm run build`.
- **Risk gate:** `sw*.js`, `resources/js/sw*` and `*.webmanifest` are high risk. Mika reviews them.

## Approaches

**UI library**, decided by Mika on 2026-12-02:
- **React with the design system's bundle (chosen).** The bundle's `Button`, `Badge`, `Card`, `Field`, `Alert` and `ScoreMeter` are React components, so the app matches the design system by construction. The cost is about 45 KB gzipped of React, downloaded once and then kept by the service worker.
- **Plain TypeScript with the design system's CSS.** Smaller, but every component is rebuilt by hand and can drift.

**Where the phone keeps the catalogue** (my call):
- **In the service worker's Cache Storage (chosen).** It's public data, re-checked with its ETag. IndexedDB stays for the person's own choices, so the panic wipe never has to touch a 3 MB catalogue.
- **In IndexedDB, next to the choices.** That mixes public data into the store the wipe and backups own.

**Service worker** (my call):
- **Hand-written, about a hundred lines (chosen).** It's high risk in the gate, so short enough to read in one sitting matters more than features.
- **`vite-plugin-pwa` with Workbox.** More features, but much more generated code to review.

## Design

### Tooling

- **Add `react` and `react-dom` 18.3, and `@vitejs/plugin-react`.** That's the version the design system's `manifest.json` declares. Also `@fontsource/oswald` and `@fontsource/open-sans`, self-hosted fonts that Vite bundles, so the fonts come from our own host. The new packages make the PR high risk.
- **For component tests,** add `@testing-library/react` and `jsdom`. Component tests opt in with `// @vitest-environment jsdom`; store tests stay on `node`. `vitest.config.ts` includes `resources/js/**/*.test.{ts,tsx}`.
- **Vite:** remove Laravel's default Instrument Sans font, and change the entry from `resources/js/app.js` to `resources/js/app/main.tsx`.
- **Remove Tailwind** (`tailwindcss`, `@tailwindcss/vite` and `resources/css/app.css`). Nothing uses it today. Its preflight restyles buttons and headings, and its `@theme` sets `--font-sans`, the same property `tokens.css` defines, so keeping it would pull the app away from the design system.
- **Fonts override the design system's README,** which says both fonts load from Google Fonts. `tokens.css` has no font import, so nothing in the design system breaks.
- **`tsconfig.json`:** `jsx: react-jsx`.

### Getting the built app into the image

**A Node build stage, decided by Mika on 2026-12-02.** Today the Dockerfile has no Node stage, `public/build` is git-ignored, and `.dockerignore` leaves out `docs/`, which the app now imports from.
- A `node:22` stage runs `npm ci && npm run build:assets`.
- `.dockerignore` lets `docs/design/system/` through and still leaves out the rest of `docs/`.
- The `app` image (for `@vite` and `/sw.js`) and the `web` image (which serves `public/`) both copy `public/build` from that stage.
- CI's Docker build job proves it on every PR. The server's `docker compose -f compose.yaml build` works as before.
- The README's "Nothing uses it yet" note on the Vite build goes.

The Dockerfile, `.dockerignore` and the deploy are high risk in the gate, so Mika reviews them.

### The design system adapter

Two modules touch the bundle, because ES imports are hoisted and the global must exist before `bundle.js` runs:
1. `resources/js/app/react-global.ts` imports React and sets `window.React = React`.
2. `resources/js/app/design.ts` imports `./react-global` first, then `docs/design/system/components/bundle.js` for its side effect, then re-exports `window.LezWatch`'s components, typed with `docs/design/system/components/index.d.ts`.

Screens import `Button`, `Field`, `Alert` and the rest from this module.

**Components the bundle doesn't have,** built in `resources/js/app/ui/` from the design tokens:
- `ToggleTile`: a button with `aria-pressed`, a letter mark, a label and a tick. Used in A1's service grid.
- `TriState`: a radio group of Exclude, Any and Include, with visible icons and accessible names ("Exclude Law enforcement").
- `Switch`: a `<button role="switch" aria-checked>` with a visible label and description.
- `Progress`: "Step N of 4" as text, plus a bar with `role="progressbar"` and `aria-valuenow`.
- `ChoiceCard`: a card wrapping a native radio or checkbox. Used in A3 and A4.

### Pages and routing

- **Laravel:** `routes/web.php` serves the app shell view for `/` and `/setup/{step}`, with the `step` constrained to 1 to 4. The view is a minimal Blade page with the manifest link, theme colour, the iOS meta tags and the Vite entry. The old `shows.blade.php` page and `ShowController::page` go.
- **No router library.** The app keeps its own route from `location.pathname`, using `history.pushState`, so the back button works between steps. The routes are `/` (home or setup) and `/setup/1` to `/setup/4`.
- **Where `/` goes:** when `setupComplete` is true, the home screen. Otherwise `/setup/1`.
- **Gaps in setup:** going straight to `/setup/3` without a region sends the person to `/setup/1`.

### Data loading

`resources/js/app/data.ts`:
- `loadCatalogue()` and `loadAvailability()` fetch `/api/shows` and `/api/availability`. The service worker answers from its cache when it can.
- They return the parsed JSON and `fromCache`. The worker adds an `X-LWTV-Cache: hit` header to any answer it serves from `lwtv-data`, and `fromCache` is true when that header is there. It means "this may be older than the server's copy", not "the network failed".
- When the worker posts `data-updated`, the home screen reloads its data. Setup screens ignore it, so a list never changes under someone's finger; the next screen loads the new copy.
- With nothing cached and no network, setup shows an `Alert`: "You're offline, and the show list hasn't downloaded yet. Connect once to finish setup."

### The setup screens

The copy is exactly as drawn in `docs/design/screens/a1` to `a4`, except where noted below. Each screen saves with `saveSettings()` when Continue is pressed. Nothing is saved while the person is still choosing. Each screen also starts from the saved settings, so going back shows what was chosen.

**A1, Region and services (#3)**
- **Country select:** every region in availability's `regions`, sorted by name.
  - The default (0.0.8) is the time zone's country (`America/Toronto` gives `CA`), from a table built from tzdata's `zone.tab` by `scripts/build-zone-map.mjs`. If availability doesn't have that country, each of `navigator.languages` in order gives its region (`en-GB` gives `GB`). Otherwise no country is chosen.
    - The time zone comes first because iOS reports the language setting, often `en-US`, whatever the phone's region. Streaming catalogues follow where the person is.
    - Both are read on the phone. Nothing is sent, and the app doesn't ask for location.
  - Continue stays disabled until a country and at least one service are chosen (0.0.8).
- **Service grid, as the contract defines it** (`docs/api/app-catalogue-v1.md`, "regions"): the region's own `services` list, in its order, which WordPress curates as most-watched first.
  - "Show all services" adds every other entry in the top-level `services`, sorted by name. It's hidden when there are none.
  - **Search (0.0.9):** a "Search services" field above the grid matches every service's name, ignoring case and accents, the same way the trope search does. While it has text, it shows matches from the whole list and hides "Show all services", and "No services match “…”." appears when nothing matches. Picks the search hides stay picked.
  - The phone doesn't count shows to build the grid.
  - **Letter marks:** going through the tiles in order, each gets its name's first character. A later tile whose mark would repeat an earlier one gets two characters: the first, plus `+` when its name ends in `+`, otherwise its second letter. That gives the drawing's "P" (Prime Video), "P+" (Paramount+) and "Pe" (Peacock).
  - Changing the country keeps only the chosen services in the new region's own `services` list.
  - A pick made under "Show all services" is kept when the screen is opened again (it's still in the top-level `services`), and the "Show all" list opens to show it.
- **Saving:**
  - The screen saves the picked services. It never saves `services: 'all'` (0.0.8: a person must pick one). The store still accepts `'all'`, and a saved `'all'` opens with no tile pressed.
  - The info `Alert` is the exact text from #3.
- **Attribution (0.0.9):** under the grid, in `small` type, the app's own line "Powered by TMDB and JustWatch". TMDB links to `https://www.themoviedb.org/?language=<lang>-<COUNTRY>`, from the phone's first language and the chosen country (`en-US` until a country is chosen). JustWatch links to its home page. Both open in a new tab. The contract says TMDB and JustWatch require a credit wherever availability is shown. These are links the person may follow, not requests the app makes. Availability's `attribution` field is no longer shown.
- **Country select** uses the design system's `Field` (`kind: 'select'`). `Field` takes region names, not codes, so the screen maps the chosen name back to its code; names are unique in `regions`.
- **The backup link** is my addition (see "Restoring from a backup").

**A2, Tropes (#4)**
- **List:** every trope in the catalogue's `terms.tropes`.
  - Sorted by name, as the contract says. The first 8 show at once, and "Show all tropes" opens the rest.
  - The search field filters by name, ignoring case and accents, across all tropes.
- **The control:** each row's `TriState` maps Exclude to `'exclude'` and Include to `'include'`. Any removes the key.
- **Footer:** "N included · M excluded".
- **Bury Your Queers:** the `dead-queers` trope is listed like any other. A3's switch is a separate filter, on each show's `queer_death` flag.

**A3, Safety filters (#5)**
- **Death switch:** "Hide shows where a queer character dies", on by default (`hideQueerDeath`).
- **Trigger warnings:** four `ChoiceCard` radios, mapped to `'show-all'`, `'hide-high'`, `'hide-med-high'` and `'hide-any'`.
- **The "Unrated shows always appear" `Alert`** is as drawn.

**A4, Show stars (#6)**
- **"Only show starred shows" switch,** off by default (`starsOnly`). While it's off, the Gold, Silver and Bronze cards are dimmed, with `aria-disabled`.
- **The tier checkboxes show the saved `starTiers`**, which default to all three ticked. The drawing shows them unticked only because they're dimmed.
- **With the switch on and no tier ticked,** "Show My List" is disabled, with the hint "Pick at least one star, or turn this off."
- **The tier descriptions are the site's `lez_stars` term descriptions**, as Mika chose on 2026-12-02. They replace the design's text:
  - **Gold:** "A show with openly queer creators, majority queer female characters and stories made for a queer audience."
  - **Silver:** "A show with openly queer creators and majority queer characters and stories made for a queer audience, but not focused on female characters." (The site's text has no final full stop; one is added here.)
  - **Bronze:** "A show with openly queer creators, many queer characters and plots, made for a general audience."
  - **Black (anti):** "A show with openly heterosexual creators, many queer characters and plots, made for a queer audience. This is not a good thing."
- **The Black-star switch** (`showAnti`) is disabled when no show in the catalogue has `star: 'anti'`, as #6 asks.
  - While it's disabled, the description adds the design's "None right now. Once any exist, they're hidden until you turn this on."
  - The label stays "Show Black-star shows", as drawn.
- **"Show My List"** saves `setupComplete: true`, then runs the end-of-setup steps.

**Stars are never shown with hearts,** because hearts mean "Shows We Love".

### Before Region: install first

*Changed in 0.5.1 (#168).* This used to come at the end of setup, with the iOS sheet after Stars and the Install button only on Home. On iOS the Home Screen app has its own storage, so someone who set up in Safari and then installed started over. So the question now comes first, before anything is chosen.

`/setup/1` opens with "Install the app to save your progress" before Region, with no step progress (it isn't one of the five steps). Its heading takes focus when it appears. Which version shows is decided once, when step 1 mounts (`installOffer()` in `setup/finish.ts`):
- **Not shown** once `setupComplete` is true (Region from Settings), when already installed (`display-mode: standalone` or `navigator.standalone`), after Skip, or in a browser that can't install, such as Firefox on a computer or another iOS browser.
- **iOS Safari:** the Share → Add to Home Screen steps, and a note that choices made in Safari won't carry over to the Home Screen app.
- **A browser with `beforeinstallprompt`:** Install calls the saved prompt. The event may arrive after the screen renders, so until it does, the screen gives the browser-menu steps, and it updates when it arrives. Once the prompt closes, either way, setup goes on to Region in the tab: Chromium shares storage between the tab and the installed app.

Skip, and the Install prompt closing, are remembered on the device (`lwtv:install-dismissed`), so a returning person isn't asked again.

### End of setup: persistence

After "Show My List", call `requestPersistence()`. The result is kept for the home screen, and nothing is shown. Then the home screen. The iOS "Keep your choices" sheet that used to show here is gone, so nobody is asked twice in one setup. A browser with `beforeinstallprompt` still gets the Install button on Home.

### Restoring from a backup

The roadmap says that when storage comes back empty, setup should point at Backup > Import. #12's settings screen isn't in this release, so A1 gets a "Have a backup? Restore it" link under the intro, shown only while `setupComplete` is false.

The link opens a small sheet: a file input, a passphrase field and Restore, calling `importBackup()`. On success, the app reloads to `/`. Errors use `BackupError`'s codes, with plain-language messages. A backup can't change an existing key here, since a device in setup has no key, so `allowKeyChange` is never needed.

This is my addition. Without it, a person whose iPhone cleared the data has a backup they can't use until 0.0.7.

### Home screen (placeholder until #7)

A heading ("Your list"), one line summarising the saved choices (region, and how many services, tropes and filters), and a "Change my choices" link to `/setup/1`. It also shows the install button when there is one. #7 replaces this screen.

### The web app manifest and icons

- **`public/manifest.webmanifest`:**
  - `id`, `start_url` and `scope` `/` (the `id` was added in 0.5.1; Chrome already derived it from `start_url`), name "LezWatch.TV" and `short_name` "LezWatch";
  - `display: standalone`, with `theme_color` set to the design system's `pink` and `background_color` to `surface`;
  - icons at 192 and 512, plus a maskable 512.
- **iOS also needs** `apple-touch-icon` (180), `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` and `apple-mobile-web-app-status-bar-style` in the page.
- **The icons are made from `docs/design/system/assets/Logos/lwtv-toaster.svg`** on a `surface` background, without redrawing or recolouring it. The PNGs are committed under `public/icons/`.

### The service worker

The worker's code lives in `resources/js/sw.js`, with its pure routing function in `resources/js/sw-routing.js`. Both match the gate's high-risk `resources/js/sw*`. `SwController` (in `app/Http/Controllers`, also high risk) serves `/sw.js`. It prepends two lines, `const BUILD = {version, files}`, taken from Vite's `public/build/manifest.json`, and `const ADMIN_PATH = null;`, and sends `Cache-Control: no-cache` and `Service-Worker-Allowed: /`. The admin path is never sent, because `/sw.js` is public and the path is a secret; the worker's routing is an allowlist, so it never caches the admin path without knowing it. No worker code goes in a Blade view, because `resources/views/*` is low risk and would skip review. `version` is a hash of the file list and of the contents of `public/build/manifest.json`, `resources/views/app.blade.php`, `public/manifest.webmanifest` and the icons, so a deploy that changes only the shell page, the web app manifest or an icon still gets a new worker.

- **Install:** pre-cache the shell page, the built JS, CSS and font files, the manifest and the icons, into `lwtv-shell-<version>`.
  - **On the very first install** (no worker was active before), it also fetches `/api/shows` and `/api/availability` into `lwtv-data`. The page that installed it isn't controlled yet, so its own requests skip the worker, and without this, "after one visit" would open offline with no data.
- **Activate:** delete every `lwtv-shell-*` cache except its own. It doesn't call `clients.claim()`, so an open app never changes code mid-session.
- **Updates:** iOS often suspends a home-screen app instead of closing it, so a waiting worker might never take over by itself. When a new worker is waiting, the home screen (never a setup screen) shows a quiet `Alert`: "A new version is ready." with a Reload button. Reload posts `{type: 'skip-waiting'}`, the worker calls `skipWaiting()`, and the page reloads once the new worker controls it.
- **Navigations** to `/` and `/setup/*`: network first with a 3-second timeout, falling back to the cached shell page.
- **`/api/shows` and `/api/availability`:**
  - The worker answers from the `lwtv-data` cache straight away when it has a copy, adding `X-LWTV-Cache: hit`.
  - It also asks the network with `If-None-Match`. A `200` replaces the cached copy and posts `{type: 'data-updated', route}` to open pages. A `304` changes nothing.
  - With no cached copy, it goes to the network.
- **The pre-cached files** (the built JS, CSS and fonts, the manifest and the icons, exactly as listed in `BUILD.files`, with no query string): answered from `lwtv-shell-<version>` first, falling back to the network. Nothing new is written to the cache.
- **Everything else,** including the admin path and anything with a query string, goes to the network untouched, never cached.
- **The way out:** `/sw.js` can be replaced by a worker that unregisters itself and deletes its caches. The runbook says how. That's the fix for a bad deploy.

The panic wipe doesn't clear `lwtv-shell-*` or `lwtv-data`. Both hold only public data that anyone can download.

### Errors

- A store call that throws `StoreWipedError` reloads the page.
- `onWiped` reloads too.
- Any other error on a screen shows an `Alert` with tone `danger` and a "Try again" button. Nothing is reported to a server.

## Testing

- **Component tests** (Vitest, jsdom, Testing Library), one file per screen:
  - every acceptance criterion in #3 to #6;
  - the saved `Settings` after Continue;
  - Back restores the choices;
  - A4's disabled states;
  - the Black-star switch with and without an `anti` show.
- **Data tests:** the top-8 services and tropes logic, the letter marks, the locale default and the search matching.
- **Routing tests:** where `/` goes with and without `setupComplete`, and the setup-gap redirect.
- **Service worker tests:** its fetch-routing function, as a pure function tested on the host. It covers which requests are cached, that admin paths and query strings are never cached, and the ETag revalidation.
- **Existing tests:** `tests/Feature/ShowsEndpointTest.php` tests `/` as the old show list, and `PublicCookiesTest` and `AdminAccessTest` request `/`. They're rewritten for the shell page.
- **PHP feature tests:**
  - `/` and `/setup/1` to `/setup/4` return the shell, and `/setup/5` gives a 404;
  - `/sw.js` lists the build files and sends the headers above;
  - the manifest is served;
  - none of these responses sets a cookie.
- **A privacy test:**
  - in `resources/js/app/`, no `fetch`, `XMLHttpRequest` or `sendBeacon` except in `data.ts`;
  - in the built output, every absolute URL is on a short allowlist: React's own `react.dev` error links and the `w3.org` namespace strings, which are text, not requests. Anything else fails the build check.
- **Manual, on an iPhone on iOS 17 or later,** before merging:
  - setup, then add to the home screen, then it opens full screen;
  - after one visit, in airplane mode, the app still opens with the data;
  - after a deploy, the "new version" prompt appears, and Reload brings in the new version.

## Left to the builder

- The exact file layout under `resources/js/app/`.
- How the design tokens become CSS custom properties in the app's CSS, as long as no token value is copied.
- The install sheet's styling, within the design system.
- Whether the four new UI parts are one file or four.

## Later

- #7 and #8 replace the home screen with the results list, the filter sheet and the empty state, and use `fromCache` to show "Showing the last saved list".
- #12 adds the full settings screen, and takes over the backup link's job.
- Dark mode, once it's designed.
