# Settings, Backup and the Admin Version Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship 0.0.10. That means an admin footer with the version, Region's post-setup offline mode, and the Settings tab with Export, Import and Delete my data (#12).

**Architecture:** Laravel reads the version into `config('app.version')`, which the entrypoint's `config:cache` freezes per deploy. The PWA gets a `/settings` route and a `Settings` screen over the existing store (`resources/js/store`). The store gains `whenWipeFinishes()` and a wipe check in `getOrCreateIdentity()`. Region learns `setupComplete` before it fetches, and returns to the screen that opened it.

**Tech Stack:** Laravel 13 / PHPUnit / Blade with Bootstrap 6. React 18 + TypeScript, Vitest with jsdom and fake-indexeddb.

**Spec:** `docs/superpowers/specs/2026-12-03-settings-and-backup-design.md`

## Global Constraints

- Base every branch on `origin/release/0.0.10`. The PRs go into `release/0.0.10`, never into `production`.
- Node 22 (`source ~/.nvm/nvm.sh && nvm use 22`). Run tests on the host. Never run `npm run build`.
- Checks: `npm test`, `npm run typecheck`, `npm run build:assets`, then `node scripts/check-built-urls.mjs`, `php artisan test`, `vendor/bin/pint --test`, and `python3 -m unittest discover -s .github/scripts -p 'test_*.py'`.
- Only `resources/js/app/data.ts` makes network calls.
- Admin: Bootstrap 6 classes, no inline `style=` or `<script>`.
- PWA: 44px touch targets, real `<button>` and `<a>` elements, no emoji, status never shown by color alone.
- Copy, verbatim:
  - Backup note: "Your backup is encrypted with a passphrase you choose. We can't recover it if you forget it."
  - Dialog title: "Delete everything?"
  - Dialog body: "This removes your filters, watched list and ratings from this device. This can't be undone."
  - Dialog buttons: "Delete everything" and "Cancel".
  - Waiting message: "Close other LezWatch tabs to finish."
  - Region offline, after setup: "You're offline, so the list of countries and services can't load. Connect to change your region."

## Review Focus

1. **An export or import against a store another tab just wiped.** The store refuses with `StoreWipedError`, and the screen reloads (App's reporter) instead of showing "Something went wrong". Test it in Task 5.
2. **Settings opened before setup is done** (typed URL). It redirects to setup step 1. Test it in Task 3, the `resolveRoute` test, and in Task 5, the App test.
3. **Delete my data tapped twice, or Escape pressed mid-delete.** There is one wipe, and the dialog can't be dismissed while it's deleting. Test it in Task 6.
4. **Region opened from Settings, then the browser's Back.** Save returns to Settings with `replace`, so Back doesn't reopen Region. Test it in Task 3, with `history.length` unchanged.
5. **An unreadable `package.json` version.** The admin still renders, with no version. Test it in Task 1.

---

## PR 1: Admin footer (branch `claude/0.0.10-admin-footer`)

### Task 1: The version in the admin footer

**Files:**
- Modify: `config/app.php`, adding a `version` key.
- Create: `app/Support/AppVersion.php`, `resources/views/admin/footer.blade.php`.
- Modify: `resources/views/admin/layout.blade.php`, to include the footer after `</main>`.
- Test: `tests/Feature/AdminFooterTest.php`, `tests/Unit/AppVersionTest.php`.

**Interfaces:**
- Produces: `App\Support\AppVersion::fromPackageJson(string $path): ?string`, and `config('app.version')` (a `?string`).

- [ ] **Step 1: Write the failing tests.**
  - Unit: `fromPackageJson` returns `'1.2.3'` for `{"version":"1.2.3"}`. It returns `null` for a missing file, invalid JSON, no `version`, or a non-string `version`.
  - Feature: `test_sign_in_and_dashboard_show_the_version`. For each of `get(adminUrl('login'))` and `signedInAs()->get(adminUrl())`, it asserts `<footer` and the text `version {$v}`, where `$v` is decoded from `base_path('package.json')`.
  - Feature: `test_footer_omits_the_version_when_unknown`. It sets `config(['app.version' => null])`, asserts `<footer`, and asserts no `version ` text.
- [ ] **Step 2: Run `php artisan test --filter 'AdminFooter|AppVersion'`.** Expected: FAIL.
- [ ] **Step 3: Implement `AppVersion::fromPackageJson`.**
  - Use `@file_get_contents` and `json_decode` with no exceptions. Return `null` for anything but a non-empty string.
  - In `config/app.php`, add `'version' => App\Support\AppVersion::fromPackageJson(base_path('package.json'))`. Add a one-line comment saying `config:cache` makes this a once-per-deploy read.
  - Footer: `<footer class="border-top bg-1 mt-auto">`, with a `container admin-main py-5 fg-secondary small` text line. The line reads "{{ config('app.name') }} admin" plus "· version {{ v }}" when the version is set.
- [ ] **Step 4: Run `php artisan test` and `vendor/bin/pint --test`.** Expected: all pass, `AdminAssetsTest` included.
- [ ] **Step 5: Commit the spec and plan, then commit `feat(admin): show the app version in a footer`.**

## PR 2: Region offline after setup (branch `claude/0.0.10-region-offline`)

### Task 2: Offline Region after setup shows Save mode

**Files:**
- Modify: `resources/js/app/setup/Region.tsx`.
- Test: `resources/js/app/setup/Region.test.tsx`.

- [ ] **Step 1: Write the failing tests.**
  - `'offline after setup shows Save mode'`. With `saveSettings({ region: 'US', services: ['netflix'], setupComplete: true })` and `avail.value = new OfflineError()`, expect:
    - the offline alert text from Global Constraints;
    - a disabled button named `Save`;
    - no `Step 1 of 4` text, and no button named `Continue`.
  - `'offline during setup keeps the setup wording'`. Before setup, expect the existing "Connect once to finish setup." and `Continue`.
- [ ] **Step 2: Run `npx vitest run resources/js/app/setup/Region.test.tsx`.** Expected: the first test FAILS.
- [ ] **Step 3: Implement.** Store `setupComplete` in its own state from `getSettings()` before `await loadAvailability()`. The offline branch then passes:
  - `showProgress={!setupComplete}`;
  - `continueLabel={setupComplete ? 'Save' : 'Continue'}`;
  - the matching alert.
- [ ] **Step 4: Run the file again.** Expected: PASS.
- [ ] **Step 5: Commit `fix(setup): Region opened offline after setup shows Save mode`.**

## PR 3: Settings, backup and delete (branch `claude/0.0.10-settings`, from `origin/release/0.0.10`)

### Task 3: The settings route, and Region's Save returns to its opener

**Files:**
- Modify: `resources/js/app/router.ts`, `resources/js/app/setup/Region.tsx`.
- Test: `resources/js/app/router.test.ts`, `resources/js/app/setup/Region.test.tsx`.

**Interfaces:**
- Produces:
  - `navigate(route, { replace?, state? }: { replace?: boolean; state?: unknown })`. The default `state` is `null`.
  - `type RegionOpener = 'home' | 'settings'`. It's read from `history.state?.from`.
  - The route `{ name: 'settings' }` in `Route`, `parseRoute('/settings')`, and `routePath`. Task 5 renders it.
  - `resolveRoute` sends `settings` to setup step 1 unless `setupComplete`.
- [ ] **Step 1: Write the failing tests.**
  - router: `parseRoute('/settings')` is `{ name: 'settings' }`, and `routePath` round-trips it. `resolveRoute({ name: 'settings' }, notComplete)` is step 1, and when complete it's unchanged. `navigate(r, { state: { from: 'settings' } })` sets `history.state.from`.
  - Region: after setup, with `history.replaceState({ from: 'settings' }, '', '/setup/1')`, Save ends at `location.pathname === '/settings'`, and `history.length` doesn't grow. Without state, Save ends at `/`, as today.
- [ ] **Step 2: Run both files.** Expected: FAIL.
- [ ] **Step 3: Implement.** Region's Save calls `navigate(from === 'settings' ? { name: 'settings' } : { name: 'home' }, { replace: true })`. Its change is in `save` only, apart from Task 2's hunk.
- [ ] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: PASS once Task 5 adds the `App` branch. Commit with Task 5.


### Task 4: The store additions

**Files:**
- Modify: `resources/js/store/db.ts`, `identity.ts`, `wipe.ts` and `index.ts`.
- Test: `resources/js/store/identity.test.ts`, `wipe.test.ts`.

**Interfaces:**
- Produces:
  - `whenWipeFinishes(): Promise<void>`, exported from `store/index.ts`. It resolves once no database delete is pending.
  - `getOrCreateIdentity()` now rejects with `StoreWipedError` when `isWiped()` is set or the wipe generation changed since the call began.
  - `db.ts` exports `isWiped(): boolean`.
- [ ] **Step 1: Write the failing tests.**
  - identity: `'rejects when a wipe lands while an existing key is read'`. Seed a key, start `getOrCreateIdentity()`, call `wipeEverything()` in the same tick, and expect a reject with `StoreWipedError`.
  - identity: the same with another tab's wipe, using the wipe tests' two-module pattern.
  - wipe: `whenWipeFinishes()` resolves at once with no wipe. While a second connection blocks the delete, it stays pending, then resolves once that connection closes.
- [ ] **Step 2: Run `npx vitest run resources/js/store`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** In `getOrCreateIdentity`, chain `.then(id => { if (isWiped() || currentWipeGeneration() !== since) throw new StoreWipedError(); return id; })` onto the returned promise, not onto the shared `creating`.
- [ ] **Step 4: Run it again.** Expected: PASS.

### Task 5: Settings screen, nav, Export and Import

**Files:**
- Create: `resources/js/app/screens/Settings.tsx`, `resources/js/app/settings/ExportSheet.tsx`.
- Modify:
  - `resources/js/app/App.tsx`, to render `Settings` for `settings`;
  - `resources/js/app/results/BottomNav.tsx`;
  - `resources/js/app/results/icons.tsx`, adding `SettingsIcon`, `DownloadIcon`, `UploadIcon`, `TrashIcon` and `ChevronIcon`;
  - `resources/js/app/screens/Home.tsx`;
  - `resources/js/app/setup/RestoreSheet.tsx`;
  - `resources/js/app/app.css`.
- Test: `resources/js/app/screens/Settings.test.tsx`, `resources/js/app/settings/ExportSheet.test.tsx`, `RestoreSheet.test.tsx`, `App.test.tsx`, and the nav tests in `results/parts.test.tsx`.

**Interfaces:**
- Consumes: `Route` `settings`, `navigate(..., { state })` and `RegionOpener` from Task 3, and the store additions from Task 4.
- Produces:
  - `BottomNav({ current: 'shows' | 'settings', onFilters?, filtersDisabled? })`. It shows four items, with `aria-current="page"` on the current one.
  - On Settings, Filters calls `navigate({ name: 'home' }, { state: { openFilters: true } })`, and Home opens the sheet on mount when it sees that.
  - `RestoreSheet({ onClose, afterSetup?: boolean })`.
- [ ] **Step 1: Write the failing tests.**
  - App: `/settings` before setup redirects to `/setup/1`. After setup, it renders the heading `Settings`.
  - Nav: four links or buttons named Shows, Filters, Region, Settings. On Settings, the Settings item has `aria-current="page"`. Clicking Filters there lands on `/` with the filter dialog open.
  - Settings:
    - The row named `Region and services` shows `United States · Netflix` from the fixture. Clicking it goes to `/setup/1` with `history.state.from === 'settings'`.
    - Offline, the row shows no summary and no alert.
    - The backup note is shown verbatim.
  - Export:
    - Mismatched passphrases show "The passphrases don't match." and no download. Seven characters shows `backupMessage('passphrase-too-short')`.
    - A valid passphrase calls `URL.createObjectURL` (spied) once, and an `<a download="lwtv-backup-YYYY-MM-DD.json">` is clicked. Then "Backup saved." shows.
  - Import after setup:
    - A backup with a different key first shows the key-change question. The question has buttons `Replace key` and `Cancel`. `Replace key` retries with `allowKeyChange: true`, and `reload` is called.
    - A backup with the same key restores without asking.
  - Review Focus 1: with `vi.spyOn(store, 'exportBackup').mockRejectedValue(new StoreWipedError())`, `reload` is called.
- [ ] **Step 2: Run the new and changed files.** Expected: FAIL.
- [ ] **Step 3: Implement.** The layout follows `c4-settings.png`. Cards are `<section>` elements with `<h2>` headings. The Region row is an `<a href="/setup/1">`. Export and Import are outline buttons, and "Delete my data" is a danger button.
  - The sheets reuse the `lw-app-sheet` and `lw-app-sheet__panel` pattern from `RestoreSheet`: Escape closes them unless busy, and focus goes to the first field.
  - Download: `const url = URL.createObjectURL(blob)`, then a temporary `<a download>`, then `click()`, then `URL.revokeObjectURL(url)`.
- [ ] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: PASS.

### Task 6: Delete my data

**Files:**
- Create: `resources/js/app/settings/DeleteDialog.tsx`.
- Modify: `resources/js/app/data.ts`, adding `deleteServerData`, and `Settings.tsx`.
- Test: `resources/js/app/settings/DeleteDialog.test.tsx`, `resources/js/app/data.test.ts`.

**Interfaces:**
- Consumes: `wipeEverything`, `whenWipeFinishes` and `reload`.
- Produces: `deleteServerData(): Promise<void>` in `data.ts`. It resolves at once and makes no request. Its comment reads "#19 fills this in, with a short timeout; until then nothing of the device's is on the server."
- [ ] **Step 1: Write the failing tests.**
  - data: `deleteServerData()` resolves, and `fetch` (spied) is not called.
  - Dialog:
    - It has `role="alertdialog"` and the name `Delete everything?`, with the body text verbatim. Focus starts on `Cancel`. Escape and `Cancel` close it with no wipe.
    - `Delete everything`: `deleteServerData` is called before `wipeEverything`, both spied with call order. Then `history.state`/path is `/`, and `reload` is called once. A double click still means one wipe.
    - When `whenWipeFinishes` is held pending (mocked), "Deleting…" shows. After `vi.advanceTimersByTime(3000)`, "Close other LezWatch tabs to finish." shows. Escape does nothing while deleting. Resolving the mock calls `reload`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use `await deleteServerData()`, then `await wipeEverything()`, then `history.replaceState(null, '', '/')`, then `await whenWipeFinishes()`, then `reload()`. Start a 3-second timer when the delete starts, and clear it on unmount.
- [ ] **Step 4: Run the full checks from Global Constraints.** Expected: all green.
- [ ] **Step 5: Update the roadmap's 0.0.10 entry**, in `docs/plans/2026-11-25-app-roadmap.md`, to what was built. Note the server delete moving to #19.
- [ ] **Step 6: Commit `feat(settings): Settings tab with backup export, import and delete my data (#12)`.**
