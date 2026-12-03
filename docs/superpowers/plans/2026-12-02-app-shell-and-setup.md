# App Shell and Guided Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve an installable React app at `/`, with the four guided setup screens (#3 to #6), a home placeholder, a web app manifest, a service worker that works offline, and a Node build stage that puts the built app in both Docker images.

**Architecture:**
- **Laravel** serves one cookie-free shell page for `/` and `/setup/1` to `/setup/4`, plus `/sw.js` from a controller.
- **React 18.3** renders everything inside it. It uses the design system's bundle through a two-module adapter, plus five small UI parts the bundle lacks.
- **Screens** read and write choices only through `resources/js/store/index.ts`. They read the catalogue and availability through `data.ts`.
- **A hand-written service worker** caches the shell and the two API files, revalidating them with ETags.

**Tech Stack:** Laravel 13, PHPUnit, React 18.3, Vite 8, TypeScript 7, Vitest 5 with jsdom and Testing Library, `@fontsource` fonts, Docker multi-stage builds.

**Spec:** `docs/superpowers/specs/2026-12-02-app-shell-and-setup-design.md`. Read it. Where this plan and the spec disagree, the spec wins.

## Global Constraints

- **Privacy:** no choice (region, service, trope, filter, star) leaves the phone, whether in a URL, header, cookie, log or request body. The app's only requests are `GET /api/shows` and `GET /api/availability`, with nothing added. No third-party request: no Google Fonts, CDN, analytics or error reporting.
- **No cookies** on `/`, `/setup/*`, `/sw.js`, `/manifest.webmanifest` or `/api/*`. `PublicCookiesTest` proves it.
- **Versions:** `react` and `react-dom` `^18.3.1`. Node 22 (`.nvmrc`). iOS 17 and later.
- **The design system** is imported from `docs/design/system/` and never copied: `tokens.css`, `components/bundle.css` and `components/bundle.js`. Use its `Button`, `Field`, `Alert`, `Card` and `Badge` wherever one fits.
- **Layout:**
  - rem sizing, 44px minimum touch targets, and real `<button>`, `<a>` and form elements with accessible names;
  - no emoji, and status never shown by colour alone;
  - a centred column, `max-width: 30rem`;
  - light theme only.
- **Store:** screens import only from `resources/js/store/index.ts`. No store schema change.
- **Copy:**
  - exactly as drawn in `docs/design/screens/a1` to `a4`, and in issues #3 to #6;
  - except A4's tier descriptions, which are the site's `lez_stars` text, and the additions the spec names: the attribution, the backup link and sheet, the install sheet, the offline alert, the update prompt, and the A4 "Pick at least one star" hint.
- **Service worker:** its code lives only in `resources/js/sw.js` and `resources/js/sw-routing.js`, served by `app/Http/Controllers/SwController.php`. Never in a Blade view.
  - No `clients.claim()`.
  - It calls `skipWaiting()` only on a `{type: 'skip-waiting'}` message.
  - It never caches the admin path or any URL with a query string.
- **Tests run on the host:** `npm test`, `npm run typecheck` and `php artisan test`. Never in the app container. Never `npm run build`, which rebuilds Docker; `npm run build:assets` is fine.
- **Commits:** Conventional Commits, each ending with the `Co-Authored-By` trailer for the model that wrote it. Never use bare `git stash`.

## Review Focus

1. **The first visit with a slow or dropped network.** The page must not hang. Setup shows the offline `Alert` when nothing is cached. The worker's first-install fetch of the two API files must not fail the install if either request fails. *(Task 8 tests that a failed data pre-fetch still installs.)*
2. **A region with no services, or one whose list is all of them.** A1 must render, with Continue working once a country is picked, and "Show all services" hidden when nothing is left to add. *(Task 5 tests both.)*
3. **Stale saved choices.** If saved `tropes` names a trope id the catalogue no longer has, or `services` names a slug availability dropped, the screens must not crash or count it. Continue must save only ids that still exist. *(Tasks 5 and 6 test it.)*
4. **Going back and forth.** Back from A3 to A1 shows the saved country and services. Reloading on `/setup/3` keeps going. `/setup/3` with no region goes to `/setup/1`. *(Task 4 tests routing; Tasks 5 and 6 test the restore.)*
5. **Another tab wipes the data during setup.** `onWiped` reloads, and a `StoreWipedError` from `saveSettings` reloads rather than showing an error. *(Task 4 tests it.)*

---

### Task 1: Front-end tooling

**Files:**
- Modify: `package.json`, `package-lock.json`, `vite.config.js`, `vitest.config.ts`, `tsconfig.json`
- Delete: `resources/css/app.css`, `resources/js/app.js`
- Create: `resources/js/app/main.tsx`, `resources/js/app/app.css`, `resources/js/app/tooling.test.tsx`

**Interfaces:**
- Produces: the Vite entry `resources/js/app/main.tsx`, and a jsdom test environment that `.test.tsx` files opt into with `// @vitest-environment jsdom`.

- [ ] **Step 1: Change the packages.**
  - `npm install react@^18.3.1 react-dom@^18.3.1 @fontsource/oswald @fontsource/open-sans`
  - `npm install -D @vitejs/plugin-react @types/react@^18 @types/react-dom@^18 @testing-library/react @testing-library/user-event jsdom`
  - `npm uninstall tailwindcss @tailwindcss/vite`
- [ ] **Step 2: Write the failing test** `resources/js/app/tooling.test.tsx`, with the jsdom pragma: `render(<p>hello</p>)`, then `expect(screen.getByText('hello')).toBeTruthy()`.
- [ ] **Step 3: Run `npx vitest run resources/js/app/tooling.test.tsx`.** Expected: FAIL. No file matches, because the include doesn't cover `.tsx`.
- [ ] **Step 4: Update the config.**
  - `vitest.config.ts`: include `resources/js/**/*.test.{ts,tsx}`, keep the store's setup file, and add `@vitejs/plugin-react`.
  - `tsconfig.json`: `"jsx": "react-jsx"`, and include `resources/js/**/*.tsx`.
  - `vite.config.js`:
    - plugins `laravel({ input: ['resources/js/app/main.tsx'] })` and `react()`;
    - drop `bunny` and Tailwind;
    - add `server.fs.allow` for `docs/design/system`.
  - `main.tsx` imports `./app.css` and renders nothing yet. `app.css` is empty for now.
- [ ] **Step 5: Check it.** Run `npm test && npm run typecheck && npm run build:assets`. Expected: all pass, the 92 store tests too, and the build writes `public/build/manifest.json` with `resources/js/app/main.tsx`.
- [ ] **Step 6: Commit:** `chore: add React and Testing Library, drop Tailwind`.

### Task 2: Design adapter and UI parts

**Files:**
- Create:
  - `resources/js/app/react-global.ts`, `resources/js/app/design.ts`, `resources/js/app/global.d.ts`
  - `resources/js/app/ui/ToggleTile.tsx`, `TriState.tsx`, `Switch.tsx`, `Progress.tsx`, `ChoiceCard.tsx`
  - `resources/js/app/ui/ui.test.tsx`, `resources/js/app/design.test.tsx`
- Modify: `resources/js/app/app.css`

**Interfaces:**
- Produces:
  - `design.ts` exports `Button`, `Badge`, `Card`, `Field`, `Alert` and `ScoreMeter`, typed from `docs/design/system/components/index.d.ts`.
  - `ToggleTile({ mark: string; label: string; pressed: boolean; onToggle(): void })`: a `<button aria-pressed>`.
  - `TriState({ name: string; label: string; value: 'exclude' | 'any' | 'include'; onChange(v) })`: a radio group. Its radios are named "Exclude {label}", "Any {label}" and "Include {label}".
  - `Switch({ label: string; description?: string; checked: boolean; disabled?: boolean; onChange(next: boolean) })`: a `<button role="switch" aria-checked>`.
  - `Progress({ step: 1 | 2 | 3 | 4 })`: "Step N of 4" as text, and `role="progressbar"` with `aria-valuemin` 1, `aria-valuemax` 4 and `aria-valuenow` N.
  - `ChoiceCard({ type: 'radio' | 'checkbox'; name: string; label: string; description?: string; icon?: ReactNode; checked: boolean; disabled?: boolean; onChange(next: boolean) })`: wraps a native input.

- [ ] **Step 1: Write the failing tests.**
  - **`design.test.tsx`:** `Button` renders a `<button>` with class `lw-btn`, and `Field kind="select" options={['A','B']}` renders a `<select>` with two options.
  - **`ui.test.tsx`:**
    - `ToggleTile` toggles `aria-pressed` when clicked, and its accessible name is the label.
    - `TriState` has three radios with the names above; clicking "Include X" calls `onChange('include')`.
    - `Switch` with `disabled` sets `aria-disabled="true"` and ignores clicks.
    - `Progress step={2}` shows "Step 2 of 4" with `aria-valuenow="2"`.
    - `ChoiceCard` with `disabled` has a disabled input.
- [ ] **Step 2: Run `npx vitest run resources/js/app`.** Expected: FAIL, with the modules not found.
- [ ] **Step 3: Implement.**
  - `react-global.ts` sets `window.React`.
  - `design.ts` imports `./react-global` first, then `../../../docs/design/system/components/bundle.js`, then reads `window.LezWatch`.
  - `app.css` imports:
    - `docs/design/system/tokens.css` and `components/bundle.css`;
    - `@fontsource/oswald/400.css`, `@fontsource/open-sans/400.css` and `@fontsource/open-sans/600.css`.

    It then sets the column layout and the UI parts' styles from token custom properties only. No token value is copied.
- [ ] **Step 4: Run `npx vitest run resources/js/app && npm run typecheck`.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(app): add the design system adapter and setup controls`.

### Task 3: The shell page, the manifest and icons

**Files:**
- Create: `resources/views/app.blade.php`, `app/Http/Controllers/AppShellController.php`, `public/manifest.webmanifest`, `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, and `tests/Feature/AppShellTest.php`
- Modify: `routes/web.php`, `app/Http/Controllers/ShowController.php` (remove `page()` and `sortedShows()`), `tests/Feature/ShowsEndpointTest.php`, `tests/Feature/PublicCookiesTest.php`, `tests/Feature/AdminAccessTest.php`
- Delete: `resources/views/shows.blade.php`

**Interfaces:**
- Produces:
  - `GET /` and `GET /setup/{step}` (`whereIn('step', ['1','2','3','4'])`) return `app.blade.php`. It has `<div id="app">`, `@vite('resources/js/app/main.tsx')`, the manifest link and `theme-color`, plus the four iOS tags and `apple-touch-icon`.
  - Laravel's `web` group must not attach a session cookie here. Copy how `/` avoids one today.

- [ ] **Step 1: Write the failing tests** in `AppShellTest`, using `withoutVite()`:
  - `/` and `/setup/1` to `/setup/4` return 200 with `id="app"` and `rel="manifest"`;
  - `/setup/5` and `/setup/0` return 404;
  - `/manifest.webmanifest` is a valid JSON file in `public/` with `display` `standalone`, `start_url` `/`, `scope` `/`, and icons at 192, 512 and maskable 512, each of which exists.
  - Rewrite the `/` assertions in `ShowsEndpointTest` (lines 105 to 120) to drop the show-list checks.
  - Keep `/` in `PublicCookiesTest` and `AdminAccessTest`, and add `/setup/1` to `PublicCookiesTest::publicUrls`.
- [ ] **Step 2: Run `php artisan test --filter='AppShell|PublicCookies|ShowsEndpoint|AdminAccess'`.** Expected: FAIL.
- [ ] **Step 3: Implement the routes and the view.**
  - `manifest.webmanifest`:
    - `name` "LezWatch.TV", `short_name` "LezWatch";
    - `theme_color` `#cb3e85` and `background_color` `#ffffff`, the `pink` and `surface` tokens.
  - Make the icons with `magick` from `docs/design/system/assets/Logos/lwtv-toaster.svg`, centred on white, without recolouring:
    - 192, 512 and 180 (apple-touch-icon);
    - the maskable 512 with the logo inside the central 80%.
  - Check that `docker/nginx/default.conf`'s nginx serves `.webmanifest` as `application/manifest+json`. If not, add a `types` entry.
- [ ] **Step 4: Run `php artisan test`.** Expected: PASS, the whole suite.
- [ ] **Step 5: Commit:** `feat: serve the app shell page and web app manifest`.

### Task 4: Data, routing and the app root

**Files:**
- Create:
  - `resources/js/app/data.ts`, `resources/js/app/types.ts`, `resources/js/app/router.ts`
  - `resources/js/app/App.tsx`, `resources/js/app/screens/Home.tsx`
  - `resources/js/app/data.test.ts`, `resources/js/app/router.test.ts`, `resources/js/app/App.test.tsx`
- Modify: `resources/js/app/main.tsx`

**Interfaces:**
- Consumes: from the store, `getSettings`, `saveSettings`, `onWiped`, `StoreWipedError` and `type Settings`.
- Produces:
  - `types.ts`: `Catalogue` and `Availability` typed from `docs/api/app-catalogue-v1.md`.
  - `data.ts`:
    - `loadCatalogue(): Promise<{ data: Catalogue; fromCache: boolean }>`;
    - `loadAvailability(): Promise<{ data: Availability; fromCache: boolean }>`;
    - `class OfflineError extends Error`, thrown on a network failure;
    - `onDataUpdated(cb: (route: '/api/shows' | '/api/availability') => void): () => void`, which listens for the worker's `data-updated` message.
  - `router.ts`:
    - `type Route = { name: 'home' } | { name: 'setup'; step: 1 | 2 | 3 | 4 }`;
    - `parseRoute(pathname: string): Route | null`;
    - `resolveRoute(route: Route, settings: Settings): Route`, which applies the redirects;
    - `navigate(route: Route): void`, using `pushState`;
    - `useRoute(): Route`.
  - `App` and `Home`:
    - `App` reads the settings and routes.
    - Any `StoreWipedError` and any `onWiped` call reload the page.
    - `Home` shows "Your list", a one-line summary of the choices, and the "Change my choices" link.
    - Any other error a screen hits shows an `Alert` with tone `danger` and a "Try again" button. Nothing is sent to a server.

- [ ] **Step 1: Write the failing tests.**
  - **`router.test.ts`:**
    - `resolveRoute(home)` goes to `setup 1` when `setupComplete` is false;
    - `resolveRoute(setup 3)` goes to `setup 1` when `region` is null;
    - `setup 2` stays when `region` is set;
    - `home` stays when `setupComplete` is true;
    - `parseRoute('/setup/9')` is `null`.
  - **`data.test.ts`**, with a stubbed `fetch`:
    - `X-LWTV-Cache: hit` gives `fromCache: true`;
    - a rejected fetch throws `OfflineError`;
    - a non-OK status throws an `Error` naming the route;
    - the request has no query string and no extra headers.
  - **`App.test.tsx`**, with fake-indexeddb and stubbed data:
    - a fresh store renders step 1's heading "Where are you watching?";
    - `setupComplete: true` renders "Your list";
    - calling the store's wipe broadcast reloads, with `location.reload` stubbed;
    - a `saveSettings` that throws `StoreWipedError` reloads, while any other error shows the "Try again" alert.
- [ ] **Step 2: Run `npx vitest run resources/js/app`.** Expected: FAIL.
- [ ] **Step 3: Implement.** `main.tsx` renders `<App/>` into `#app`. Until Task 5, step 1 can be a stub that renders only its heading.
- [ ] **Step 4: Run `npm test && npm run typecheck`.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(app): add routing, data loading and the home placeholder`.

### Task 5: A1 Region and services, and A2 Tropes

**Files:**
- Create:
  - `resources/js/app/setup/logic.ts`, `resources/js/app/setup/logic.test.ts`
  - `resources/js/app/setup/Region.tsx`, `resources/js/app/setup/Tropes.tsx`, `resources/js/app/setup/SetupLayout.tsx`
  - `resources/js/app/setup/Region.test.tsx`, `resources/js/app/setup/Tropes.test.tsx`
- Modify: `resources/js/app/App.tsx`

**Interfaces:**
- Produces, in `logic.ts`:
  - `regionOptions(a: Availability): Array<{ code: string; name: string }>`, sorted by name;
  - `defaultRegion(a: Availability, language: string): string | null`;
  - `serviceGrid(a: Availability, region: string): { grid: string[]; rest: string[] }`. `grid` is the region's list in order; `rest` is the other top-level slugs, sorted by `name`.
  - `letterMarks(names: string[]): string[]`, using the spec's rule;
  - `tropeList(c: Catalogue): Array<{ id: number; name: string }>`, sorted by name;
  - `matchesSearch(name: string, query: string): boolean`, ignoring case and accents;
  - `cleanTropes(saved, c)` and `cleanServices(saved, a, region)`, which drop ids and slugs the data no longer has.
- `SetupLayout({ step, title, intro, children, footer?, onContinue, continueLabel?, continueDisabled? })` draws the logo, `Progress`, the heading and the pinned Continue `Button`.

- [ ] **Step 1: Write the failing logic tests** with `tests/Fixtures/app/*.json`:
  - `letterMarks(['Netflix','Max','Prime Video','Hulu','Disney+','Paramount+','Peacock','Apple TV+'])` is `['N','M','P','H','D','P+','Pe','A']`;
  - `defaultRegion(a,'en-GB')` is `'GB'`, `defaultRegion(a,'fr-FR')` is `null` with the fixture, and `defaultRegion(a,'en')` is `null`;
  - US in the fixture gives its 8 slugs in order as the grid, with `rest` `['bbc-iplayer']`;
  - GB gives its 4 slugs as the grid, with the other 5 in `rest`, sorted by `name`;
  - a region built in the test whose list holds every service gives `rest: []`;
  - `matchesSearch('Ça va','ca')` is true;
  - `cleanTropes({ 99999: 'include' }, c)` is `{}`.
- [ ] **Step 2: Write the failing screen tests.**
  - **`Region.test.tsx`:**
    - Continue is disabled until a country is chosen;
    - with no service picked, Continue saves `services: 'all'`;
    - picking two tiles saves those slugs and the region, and goes to step 2;
    - "Show all services" adds the `rest` tiles, and is absent when `rest` is empty;
    - the #3 alert text is exact;
    - the attribution link has availability's `attribution.url`;
    - after saving, a re-render starts from the saved choices;
    - changing the country keeps only the services the new region has.
  - **`Tropes.test.tsx`:**
    - with a catalogue built in the test with 12 tropes (the fixture has only 5), 8 rows show, then "Show all tropes" shows all 12;
    - with the fixture's 5, all show and there's no "Show all tropes";
    - search filters across all tropes;
    - setting Include on one and Exclude on another shows "1 included · 1 excluded";
    - Continue saves `{id:'include', id2:'exclude'}` and goes to step 3;
    - Any removes the key.
- [ ] **Step 3: Run `npx vitest run resources/js/app/setup`.** Expected: FAIL.
- [ ] **Step 4: Implement both screens and wire them into `App`.** On `OfflineError` with nothing cached, show the spec's offline `Alert`. Leave a slot under A1's intro for Task 7's backup link.
- [ ] **Step 5: Run `npm test && npm run typecheck`.** Expected: PASS.
- [ ] **Step 6: Commit:** `feat(app): add the region, services and tropes setup steps`.

### Task 6: A3 Safety filters, A4 Show stars, and the end of setup

**Files:**
- Create:
  - `resources/js/app/setup/Safety.tsx`, `resources/js/app/setup/Stars.tsx`, `resources/js/app/setup/finish.ts`, `resources/js/app/setup/InstallSheet.tsx`
  - `resources/js/app/setup/Safety.test.tsx`, `resources/js/app/setup/Stars.test.tsx`, `resources/js/app/setup/finish.test.ts`
- Modify: `resources/js/app/App.tsx`, `resources/js/app/screens/Home.tsx`

**Interfaces:**
- Consumes: from the store, `requestPersistence` and `storageStatus`.
- Produces:
  - `STAR_DESCRIPTIONS: Record<'gold'|'silver'|'bronze'|'anti', string>`, holding the spec's four strings exactly.
  - `finishSetup(): Promise<{ showIosInstall: boolean }>`. It calls `requestPersistence()`. It returns `showIosInstall` true only when `storageStatus().installed` is false, the browser is iOS Safari, and "Not now" hasn't been chosen before (`localStorage['lwtv:install-dismissed']`, wrapped in try/catch).
  - `useInstallPrompt(): { canInstall: boolean; install(): Promise<void> }`, which captures `beforeinstallprompt`. `Home` shows an Install button when `canInstall` is true.

- [ ] **Step 1: Write the failing tests.**
  - **`Safety.test.tsx`:**
    - the death switch starts on;
    - the four radios have the drawn labels;
    - choosing "Hide shows with Medium or High warnings" and pressing Continue saves `triggers: 'hide-med-high'` and `hideQueerDeath` as shown;
    - the "Unrated shows always appear" text is exact.
  - **`Stars.test.tsx`:**
    - the starred switch starts off, and the three tier cards are `aria-disabled` while it's off;
    - the tiers start ticked from the saved `starTiers`;
    - with the switch on and every tier unticked, "Show My List" is disabled and the hint shows;
    - the four descriptions match `STAR_DESCRIPTIONS`;
    - with a catalogue that has no `anti` show, the Black-star switch is disabled and shows "None right now…";
    - with an `anti` show, it's enabled;
    - "Show My List" saves `setupComplete: true`, then lands on Home;
    - no text or accessible name contains "heart".
  - **`finish.test.ts`:**
    - `requestPersistence` is called once;
    - with `installed: true`, no sheet;
    - with an iOS Safari user agent and not installed, the sheet shows;
    - after "Not now", it doesn't show again;
    - a throwing `localStorage` still works.
- [ ] **Step 2: Run `npx vitest run resources/js/app/setup`.** Expected: FAIL.
- [ ] **Step 3: Implement.** `InstallSheet` shows the spec's iOS copy with a "Not now" `Button`.
- [ ] **Step 4: Run `npm test && npm run typecheck`.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(app): add the safety and star setup steps and the install prompt`.

### Task 7: Restore from a backup during setup

**Files:**
- Create: `resources/js/app/setup/RestoreSheet.tsx`, `resources/js/app/setup/RestoreSheet.test.tsx`
- Modify: `resources/js/app/setup/Region.tsx`

**Interfaces:**
- Consumes: from the store, `importBackup` and `BackupError` (codes `not-a-backup`, `unsupported-version`, `wrong-passphrase-or-damaged`, `invalid-contents`, `key-change-needs-confirmation`, `passphrase-too-short`).
- Produces: `backupMessage(code): string`, the plain-language message for each code.

- [ ] **Step 1: Write the failing tests.**
  - "Have a backup? Restore it" shows on A1 only while `setupComplete` is false.
  - The sheet has a file input and a passphrase `Field`.
  - Restoring a real backup made by `exportBackup` in the same test reloads to `/`.
  - A wrong passphrase shows the `wrong-passphrase-or-damaged` message and leaves the settings unchanged.
  - Every `BackupErrorCode` has a non-empty message.
- [ ] **Step 2: Run `npx vitest run resources/js/app/setup/RestoreSheet.test.tsx`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Never pass `allowKeyChange`. A device in setup has no key. If `key-change-needs-confirmation` does appear, show its message.
- [ ] **Step 4: Run `npm test && npm run typecheck`.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(app): restore a backup from the first setup step`.

### Task 8: The service worker

**Files:**
- Create:
  - `resources/js/sw-routing.js` (plain JS, with a JSDoc-typed pure function), `resources/js/sw.js`, `resources/js/sw-routing.test.ts`
  - `app/Http/Controllers/SwController.php`, `tests/Feature/ServiceWorkerTest.php`
  - `resources/js/app/sw-register.ts`, `resources/js/app/sw-register.test.ts`
- Modify: `routes/web.php`, `resources/js/app/main.tsx`, `resources/js/app/screens/Home.tsx`, `docs/runbooks/` (a new `service-worker.md`)

**Interfaces:**
- Produces:
  - `route(url: string, method: string, adminPath: string | null, origin: string): 'shell' | 'data' | 'network'`, in `sw-routing.js`:
    - `'shell'` is a GET navigation to `/` or `/setup/1` to `/setup/4`;
    - `'data'` is a GET of exactly `/api/shows` or `/api/availability`, with no query string;
    - everything else is `'network'`.
  - `sw.js`:
    - a `BUILD` global, `{version: string, files: string[]}`, prepended by the controller;
    - an `ADMIN_PATH` global, prepended the same way (`null` when the admin is off);
    - install, activate, fetch and message handlers as the spec describes.
  - `SwController@show` serves `GET /sw.js`:
    - `Content-Type: application/javascript`, `Cache-Control: no-cache` and `Service-Worker-Allowed: /`;
    - no cookies;
    - 503 when `public/build/manifest.json` is missing.
  - `sw-register.ts`:
    - `registerWorker(): void`;
    - `useUpdateReady(): { ready: boolean; reload(): void }`.

- [ ] **Step 1: Write the failing tests.**
  - **`sw-routing.test.ts`:**
    - `/` and `/setup/2` navigations are `'shell'`;
    - `/api/shows` is `'data'`, but `/api/shows?x=1` is `'network'`;
    - a POST is `'network'`;
    - `/<adminPath>/login` is `'network'`;
    - another origin is `'network'`.
  - **`ServiceWorkerTest`**, with a temporary `public/build/manifest.json`:
    - the body starts with `const BUILD = ` and lists every manifest `file`, `css` and `assets` entry, plus `/`, `/manifest.webmanifest` and the icons;
    - the version changes when the manifest changes;
    - the headers are exact;
    - no cookies;
    - 503 without a manifest.
  - **`sw-register.test.ts`:**
    - `registerWorker` registers `/sw.js` with scope `/` when `serviceWorker` exists, and does nothing otherwise;
    - a waiting worker sets `ready`;
    - `reload()` posts `{type:'skip-waiting'}`.
- [ ] **Step 2: Run the tests:** `npx vitest run resources/js/sw-routing.test.ts resources/js/app/sw-register.test.ts`, and `php artisan test --filter=ServiceWorker`. Expected: FAIL.
- [ ] **Step 3: Implement `sw.js`.**
  - It imports nothing. `SwController` builds the body as the globals, then `sw-routing.js` with its `export ` keywords removed (the file uses `export function route` so Vitest can import it), then `sw.js`. `ServiceWorkerTest` checks that the body has no `export` or `import` statement.
  - **Install:** cache `BUILD.files`. On the first install only (no `registration.active`), also try both data routes. A failure there is caught and logged to the console, and doesn't fail the install.
  - **Activate:** delete the old `lwtv-shell-*` caches.
  - **Fetch, by `route()`:**
    - `'shell'`: network first with a 3-second timeout, falling back to the cache.
    - `'data'`: answer from `lwtv-data` with `X-LWTV-Cache: hit` straight away when cached, and revalidate with `If-None-Match`. A `200` stores the new copy and posts `data-updated` to every client. Without a cached copy, go to the network and store the answer.
    - `'network'`: don't call `respondWith`.
  - **Message:** `skip-waiting` calls `self.skipWaiting()`.
  - `Home` shows the update `Alert` when `ready` is true.
- [ ] **Step 4: Write `docs/runbooks/service-worker.md`.** It says how to ship a self-unregistering `sw.js` after a bad deploy, and how to check the worker in Safari's Web Inspector.
- [ ] **Step 5: Run `npm test && npm run typecheck && php artisan test`.** Expected: PASS.
- [ ] **Step 6: Commit:** `feat(app): add the offline service worker and update prompt`.

### Task 9: Build stage, CI and docs

**Files:**
- Modify: `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml`, `README.md`, `CHANGELOG.md` (`[Unreleased]`), `docs/plans/2026-11-25-app-roadmap.md`
- Create: `scripts/check-built-urls.mjs`

**Interfaces:**
- Produces: a `node:22` stage named `assets`. Both `app` and `web` copy `/app/public/build` from it into `public/build`.

- [ ] **Step 1: Write the failing check** `scripts/check-built-urls.mjs`.
  - It scans `public/build/**/*.{js,css}` for `https?://` URLs, and fails on any not on its allowlist:
    - `https://react.dev/errors/`
    - `http://www.w3.org/2000/svg`
    - `http://www.w3.org/1998/Math/MathML`
    - `http://www.w3.org/1999/xhtml`
    - `http://www.w3.org/1999/xlink`
    - `http://www.w3.org/XML/1998/namespace`
  - It also fails when `resources/js/app/**` has `fetch(`, `XMLHttpRequest` or `sendBeacon` outside `data.ts`.
  - Run `npm run build:assets && node scripts/check-built-urls.mjs`. Expected: PASS, or FAIL naming a URL. Add each React namespace string it really finds to the allowlist, and nothing else.
- [ ] **Step 2: Change the Dockerfile and `.dockerignore`.**
  - Dockerfile: `FROM node:22-bookworm-slim AS assets`, `WORKDIR /app`, copy `package.json` and `package-lock.json`, `npm ci`, copy the rest, then `npm run build:assets`.
  - `.dockerignore`: replace `docs` with `docs/*` and `!docs/design/system`.
- [ ] **Step 3: Update CI.**
  - In the PHPUnit job, after the front-end tests: "Build assets" (`npm run build:assets`), then "Built URL check" (`node scripts/check-built-urls.mjs`).
  - The Docker job already builds both targets, and now proves the stage.
- [ ] **Step 4: Verify locally,** without `npm run build`.
  - `docker build --target app -t lwtv-pwa-app:check .` and `docker build --target web -t lwtv-pwa-web:check .`.
  - Then `docker run --rm --entrypoint ls lwtv-pwa-web:check /var/www/html/public/build/manifest.json`. Expected: the file exists in both images.
- [ ] **Step 5: Update the docs.**
  - **README:** remove "Nothing uses it yet". Describe the shell, `npm run dev`, and that the images build the assets.
  - **CHANGELOG:** `[Unreleased]` entries: Added the app shell, the four setup steps, install support and offline use. Removed Tailwind and the Blade show list.
  - **Roadmap:** add the shell under "Next, in order", and tick the setup screens once merged.
- [ ] **Step 6: Run everything:** `npm test && npm run typecheck && npm run build:assets && node scripts/check-built-urls.mjs && vendor/bin/pint --test && php artisan test`. Expected: all pass.
- [ ] **Step 7: Commit:** `build: build the app's assets in a Node stage of the images`.

**Manual check on an iPhone (iOS 17 or later),** for the PR body:
- setup, then add to the home screen, then it opens full screen;
- after one visit, in airplane mode, the app opens with the data;
- after a deploy, "A new version is ready." appears, and Reload brings in the new version.
