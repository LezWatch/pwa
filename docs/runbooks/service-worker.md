# Runbook: the offline service worker

The app's service worker keeps the app and the show list on the phone, so it
opens with no signal. This page says how it updates, how to check it, and how
to get everyone off it after a bad deploy.

**Jump to:**

* [How it works](#1-how-it-works) ·
* [Check it in Safari's Web Inspector](#2-check-it-in-safaris-web-inspector) ·
* [The way out: ship a self-unregistering worker](#3-the-way-out-ship-a-self-unregistering-worker) ·
* [Troubleshooting](#4-troubleshooting-by-symptom)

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
* **Pages** (`/` and `/setup/1` to `/setup/4`): the network first, then this
  build's cached `/` after 3 seconds, or when the network fails or answers 5xx.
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

Expect `200`, `Content-Type: application/javascript`,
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
   `fetch` or `message` listener, so `ServiceWorkerTest` fails on purpose (it
   checks the served body has all four listeners), and so does
   `resources/js/sw.test.ts`, which runs the normal handlers. In the same PR,
   mark those tests skipped with a comment that points here. Say so
   in the PR; it is high risk, so Mika reviews it.
3. Merge and deploy as usual. The build must change for nothing else; this is
   the only change in the release.
4. Check it: `curl -s https://pwa.lezwatchtv.com/sw.js | grep -c unregister`
   prints `1`. On a test iPhone, open the app twice; in Web Inspector, the
   Service Worker entry is gone and Cache Storage has no `lwtv-*` caches.
5. Leave it live long enough for phones to pick it up: at least two weeks,
   since a phone only gets it when the app is opened. While it's live, the
   app's `registerWorker()` registers it again on every load, and it removes
   itself again each time. That's harmless.
6. Then fix the real bug, put the normal `sw.js` back, un-skip the tests, and
   deploy. Phones install the normal worker fresh, as on a first visit.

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
