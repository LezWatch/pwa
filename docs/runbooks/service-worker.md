# Runbook: the offline service worker

The app's service worker keeps the app and the show list on the phone, so it
opens with no signal. This page says how it updates, how to check it, and how
to get everyone off it after a bad deploy.

**Jump to:**

* [How it works](#1-how-it-works) ·
* [Check it in Safari's Web Inspector](#2-check-it-in-safaris-web-inspector) ·
* [The way out: ship a self-unregistering worker](#3-the-way-out-ship-a-self-unregistering-worker) ·
* [Troubleshooting](#4-troubleshooting-by-symptom) ·
* [Repeat the dry run on an iPhone](#5-repeat-the-dry-run-on-an-iphone) ·
* [Last dry run](#last-dry-run)

## Before you start

* The worker's code is only in `resources/js/sw.js` and
  `resources/js/sw-routing.js`. `app/Http/Controllers/SwController.php` serves
  them as `/sw.js`. All three are high risk in the gate, so Mika reviews them.
* `/sw.js` starts with two lines the controller writes:
  `const BUILD = {version, files}`, from `public/build/manifest.json`, and
  `const ADMIN_PATH = null;`. The admin path is never sent: `/sw.js` is
  public, and the worker's routing is an allowlist, so it never caches the
  admin path anyway. `version` is a hash of the file list and of the contents
  of `public/build/manifest.json`, `resources/views/app.blade.php`,
  `public/manifest.webmanifest` and the icons, so every deploy that changes
  any of them gets a new cache, `lwtv-shell-<version>`.
* `/sw.js` answers `503` when the image has no `public/build/manifest.json`.
  A phone that already has a worker keeps it; nothing breaks.

---

## 1. How it works

* **Install:** caches `/`, the manifest, the icons and every built JS, CSS
  and font file into `lwtv-shell-<version>`. If any of them fails, the install
  fails and the phone keeps the worker it had. On a phone's very first install
  only, it also saves `/api/shows` and `/api/availability` into `lwtv-data`.
* **Activate:** deletes the other `lwtv-shell-*` caches. It never claims open
  pages, so an open app never changes code mid-session.
* **Pages** (`/`, `/setup/1` to `/setup/4`, `/settings` and `/show/<id>`,
  where `<id>` is a whole number with no leading zero): the network first,
  then this build's cached `/` after 3 seconds, or when the network fails or
  answers 5xx. Every page is the same app, so a show page opens offline even
  if it was never opened before. `SHELL_ROUTE` in `sw-routing.js` is the list.
* **Data** (`/api/shows` and `/api/availability`, with no query string): the
  cached copy at once, with `X-LWTV-Cache: hit`, then a check with
  `If-None-Match`. A changed copy is stored, and open pages get
  `{type: 'data-updated', route}`.
* **The pre-cached files** (the built JS, CSS and fonts, the manifest and the
  icons, exactly as listed in `BUILD.files`, with no query string): this
  build's cached copy first, then the network. Nothing new is cached.
* **Everything else,** including the admin path and anything with a query
  string, goes to the network and is never cached.
* **Updates:** a new worker waits. The home screen shows "A new version is
  ready." with a Reload button, which posts `{type: 'skip-waiting'}`; the page
  reloads once the new worker is in charge. The app also asks for a new
  `/sw.js` each time it comes back to the front, because iOS often suspends a
  home-screen app instead of closing it.

The panic wipe doesn't touch these caches. They hold only public data.

---

## 2. Check it in Safari's Web Inspector

### 2.1 Desktop Safari

1. Safari > Settings > Advanced: turn on **Show features for web developers**.
2. Open the site, then **Develop > Service Workers > pwa.lezwatchtv.com**.
   That opens an inspector for the worker itself.
3. In its Console, `BUILD.version` is the build the worker has, and
   `BUILD.files` what it cached. Compare `BUILD.version` with the live one:

   ```bash
   curl -s https://pwa.lezwatchtv.com/sw.js | head -c 200
   ```

4. In the page's own inspector (Develop > the page), the **Storage** tab >
   **Cache Storage** lists `lwtv-shell-<version>` and `lwtv-data`. There should
   be one `lwtv-shell-*` cache once the new worker is active.

### 2.2 An iPhone, in Safari or from the home screen

1. On the iPhone: Settings > Apps > Safari > Advanced: turn on **Web Inspector**.
2. Connect it to the Mac with a cable, and trust the Mac if asked.
3. On the Mac: **Develop > (the iPhone's name)**. The app is listed under
   Safari, or under its own name when it runs from the home screen. Pick
   **Service Worker** under it to inspect the worker, or the page to inspect
   the page.
4. Check as in 2.1. In the page's console,
   `(await navigator.serviceWorker.getRegistration()).waiting` is the new
   worker that's waiting for Reload, or `null`.

### 2.3 Check the headers

```bash
curl -sI https://pwa.lezwatchtv.com/sw.js
```

Expect `200`, `Content-Type: application/javascript; charset=utf-8`,
`Cache-Control: no-cache, private`, `Service-Worker-Allowed: /`, and no
`Set-Cookie`. nginx sends `/sw.js` to PHP, because there's no such file in
`public/`. Never put a `sw.js` in `public/`, or nginx would serve it instead.

---

## 3. The way out: ship a self-unregistering worker

Use this when a deploy has left phones on a broken app that Reload can't fix,
such as a worker that caches a broken page or a bad routing rule.

What it does: the next time each phone checks `/sw.js` (when the app opens or
comes back to the front), it gets a worker that takes over at once, deletes
the `lwtv-*` caches, unregisters itself and reloads open pages from the
network. **It never touches IndexedDB**, so nobody loses their choices,
ratings or key.

1. Branch from `production`. Replace the whole of `resources/js/sw.js` with:

   ```js
   // Emergency worker: removes the offline worker and its caches.
   // See docs/runbooks/service-worker.md, section 3.
   self.addEventListener('install', () => {
       self.skipWaiting();
   });

   self.addEventListener('activate', (event) => {
       event.waitUntil(
           (async () => {
               const names = await caches.keys();
               await Promise.all(names.filter((n) => n.startsWith('lwtv-')).map((n) => caches.delete(n)));
               await self.registration.unregister();
               const pages = await self.clients.matchAll({ type: 'window' });
               await Promise.all(pages.map((p) => p.navigate(p.url).catch(() => {})));
           })(),
       );
   });
   ```

   Don't add `includeUncontrolled` to `matchAll`, or `clients.claim()`. Only
   pages the old worker controlled are reloaded. A page loaded after that
   isn't controlled, so it registers the emergency worker again without
   being reloaded again, and there's no reload loop.

   Leave `sw-routing.js` and `SwController` alone. The controller still adds
   `BUILD` and the routing function in front, which do nothing here.
2. This deliberately breaks two rules the normal worker keeps: it skips
   waiting without being asked, and it reloads open pages. It also has no
   `fetch` or `message` listener, so two sets of tests fail on purpose:

   * In `tests/Feature/ServiceWorkerTest.php`, one test:
     `test_the_body_is_a_classic_script_with_the_routing_and_the_handlers`.
     It stops at the missing `fetch` listener. The other tests there pass.
   * `resources/js/sw.test.ts`, which runs the normal handlers: 18 of its
     19 tests fail. The one that passes ("does not fetch the data routes
     when updating an existing worker") passes only by accident.

   In the same PR, skip them, with a comment that points here:

   * Make this the first line of that PHPUnit test:

     ```php
     $this->markTestSkipped('The emergency worker is live: see docs/runbooks/service-worker.md, section 3.');
     ```

   * Skip every test in `sw.test.ts`:

     ```bash
     sed -i '' 's/^it(/it.skip(/' resources/js/sw.test.ts
     ```

   Then `php artisan test` shows 1 skipped and `npx vitest run` 19 skipped,
   with nothing failing. `sw-routing.test.ts` and `sw-register.test.ts` don't
   change. Say all this in the PR; it is high risk, so Mika reviews it.
3. Merge and deploy as usual. The build must change for nothing else; this is
   the only change in the release.
4. Check it: `curl -s https://pwa.lezwatchtv.com/sw.js | grep -c unregister`
   prints `1`. On a test iPhone, open the app twice; in Web Inspector, the
   Service Worker entry is gone and Cache Storage has no `lwtv-*` caches.
   [Section 5](#5-repeat-the-dry-run-on-an-iphone) has the full checklist.

   The first load after the deploy is still served by the old worker. The
   emergency worker takes over during that load, then reloads the page once
   from the network.
5. Leave it live long enough for phones to pick it up: at least two weeks,
   since a phone only gets it when the app is opened. While it's live, the
   app's `registerWorker()` registers it again on every load, and it removes
   itself again each time. That's harmless.
6. Then fix the real bug, put the normal `sw.js` back, un-skip the tests, and
   deploy. Phones install the normal worker fresh, as on a first visit: one
   `lwtv-shell-*` cache, and `lwtv-data` saved again. As on any first visit,
   the page that installs it isn't controlled until the next load.

If the bad deploy also broke `/` itself, roll the release back as well; the
emergency worker only gets phones back to the network.

---

## 4. Troubleshooting, by symptom

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| No "new version" prompt after a deploy | The phone hasn't checked yet, or the install failed | Bring the app to the front. In Web Inspector, check the worker's console for a failed `addAll`, usually a build file that 404s. |
| The prompt shows, but Reload does nothing | The waiting worker was replaced or failed | The app reloads anyway after 5 seconds. If it keeps coming back, check the worker's console. |
| After Reload, the prompt comes back | Activation took longer than 5 seconds, so the fallback reloaded the page while the old worker was still in charge | Nothing is broken. Press Reload again once the new worker has activated. |
| `/sw.js` answers 503 | The image has no `public/build/manifest.json` | Fix the Node build stage in the Dockerfile. Phones keep their worker meanwhile. |
| `Set-Cookie` on `/sw.js` | A middleware was added to the `public` group | Remove it. `PublicCookiesTest` should have caught this. |
| Offline, the app opens with no shows | The first install couldn't save the data (for example, before the first sync) | Open the app once with a signal. The worker saves the list when the app asks for it. |
| Two `lwtv-shell-*` caches | A new worker is still waiting | Reload from the home screen prompt, or close every tab of the app. |

---

## 5. Repeat the dry run on an iPhone

This repeats section 3's steps 4 and 5 on Safari, which the last dry run
didn't cover. Service workers need HTTPS everywhere but `localhost`, so a
real iPhone can't use `http://<the Mac's IP>:8069`. Use an HTTPS copy of the
app: production, if you choose to run it there (it leaves everyone without
offline support until the normal worker is back), or a tunnel to your local
build. The iOS Simulator's Safari can use `http://localhost:8069` directly,
but it isn't a real phone.

Set up Web Inspector as in [2.2](#22-an-iphone-in-safari-or-from-the-home-screen).
Then:

1. **Before.** With the normal worker live, open the app from the home
   screen. Finish setup, mark a show as watched, and open its `/show/<id>`
   page.
2. In the page's console, run this and keep the answer. It prints counts and
   dates, never the key itself:

   ```js
   const db = await new Promise((ok) => { const r = indexedDB.open('lwtv'); r.onsuccess = () => ok(r.result); });
   const n = (s) => new Promise((ok) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result); });
   const [s, w, k] = [await n('settings'), await n('watched'), await n('identity')];
   db.close();
   JSON.stringify({
     caches: await caches.keys(),
     worker: (await navigator.serviceWorker.getRegistration())?.active?.scriptURL ?? null,
     settings: s.length, watched: w.map((x) => x.showId), keyCreatedAt: k[0]?.createdAt ?? null,
   });
   ```

   Expect one `lwtv-shell-*` cache, `lwtv-data`, and the worker at `/sw.js`.
   `keyCreatedAt` is `null` until rating ships, which is fine.
3. **Offline.** Turn on Airplane Mode. Close the app fully (swipe it away),
   open it again, then open a show page. Both load. Turn Airplane Mode off.
4. **Swap in the emergency worker** (section 3, step 1) and deploy it.
   Check with `curl -s <the site>/sw.js | grep -c unregister`, which prints `1`.
5. **With the app still open,** switch to another app and back, so it
   checks for a new worker. Within a few seconds it reloads once by itself.
   Watch it for 30 seconds: it must not reload again.
6. Run the snippet from step 2 again. Expect `caches: []` and
   `worker: null`, and the same `settings`, `watched` and `keyCreatedAt` as
   before. In Develop > (the iPhone), the Service Worker entry is gone.
7. Close the app fully and open it again. Still no caches and no worker, and
   your choices are still there.
8. **Put the normal worker back** (section 3, step 6) and deploy. Open the
   app twice. Expect one `lwtv-shell-*` cache and `lwtv-data`, then repeat
   step 3: it opens offline again.

Write the date, the iOS version and anything that differed in
[Last dry run](#last-dry-run).

---

## Last dry run

**2026-12-04, local build of `release/0.1.0`, Chrome 158 on macOS** (#90).

What was tested, in order:

* The normal worker installed on first load: `lwtv-shell-<version>` and
  `lwtv-data`. With the web container stopped, `/`, `/settings`, a show page
  already opened and one never opened all loaded from the cache.
* With section 3's emergency `sw.js` swapped in (not committed), one reload
  of an open `/show/<id>` page: the emergency worker installed, deleted both
  `lwtv-*` caches, unregistered, and reloaded the page once from the network.
  The page it loaded registered the emergency worker again, which removed
  itself without reloading anything. The nginx log showed no further loads.
  A second visit: no caches, no worker.
* IndexedDB was the same before and after: the settings, the watched list
  and a rating key. Nothing in 0.1.0 makes a rating key yet, so a test one
  was written in the same shape as `getOrCreateIdentity()` makes it.
* With the emergency worker in place, the tests failed exactly as step 2 now
  describes, and the two skips in step 2 made both suites pass.
* With the normal `sw.js` back, a fresh install, as on a first visit, and
  the app opened offline again.

What was found: the emergency worker works as written. The runbook was out
of date in places, now fixed: section 1's page list (no `/settings` or
`/show/<id>`), the `Content-Type` in 2.3 (it has `; charset=utf-8`), and how
many tests step 2 breaks.

Not covered:

* **iOS Safari**, including a home-screen app. Use
  [section 5](#5-repeat-the-dry-run-on-an-iphone). Watch step 5 closely:
  the reload is `WindowClient.navigate()`, which the run only proved in
  Chrome. If Safari doesn't reload, the caches and the worker should still
  be gone, and the app is back on the network after the next manual open.
* Production. Nothing was deployed.
* The Claude desktop app's built-in browser can't register a service worker,
  so the run used Chrome.
