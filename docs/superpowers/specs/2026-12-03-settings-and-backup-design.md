# Settings, Backup and the Admin Version

**Release:** 0.0.10 (milestone "Settings and Backup")
**Issues:** #12 (C4, Settings and the delete confirmation)
**Boards:** `docs/design/screens/c4-settings.png`, `c4-delete-confirmation.png`
**Builds on:** the on-device store (0.0.4, `2026-11-24-on-device-storage-design.md`), the app shell and setup (0.0.6), the results list and bottom nav (0.0.9)

**Status:** draft, waiting on Mika's approval, and on her OK for the delete dialog's wording.

## Intent

The store has had export, import and wipe since 0.0.4, but no screen uses them except the setup restore sheet. A person who has finished setup can't back up, restore or delete their data. That makes the "your data stays on your phone" promise hard to act on. This release adds the Settings tab that does those three things. It also closes two loose ends from 0.0.9 and adds a staff-facing version footer, so anyone looking at the admin can see which build is running.

## Goals

1. **Admin footer.** Every admin page, the sign-in page included, ends with a footer that shows the running app version, read from `package.json`.
2. **Settings tab (C4).** A fourth bottom-nav item, Settings, opens `/settings`. It holds:
   - a "Region and services" row that opens Region in Save mode, with a summary like "United States · Netflix, Max, Prime Video";
   - a Backup card with Export and Import, and the note "Your backup is encrypted with a passphrase you choose. We can't recover it if you forget it.";
   - a "Your data" card with a danger "Delete my data" button that opens the C4 confirmation.
3. **Delete my data** wipes the device and returns the person to setup step 1. A tab that is still waiting for the delete says "Close other LezWatch tabs to finish." after 3 seconds.
4. **No signing with a destroyed key.** `getOrCreateIdentity()` never resolves with a key that a wipe has destroyed.
5. **Region offline after setup** shows the post-setup Save mode, not "Step 1 of 4" and setup wording.

## Non-goals

- **The server delete.** The ratings service (#15 to #19) doesn't exist, so there is nothing on the server to delete. The wipe is local only. See "Server delete" below.
- Show detail (#9), rating (#10, #11), dark mode.
- Changing the backup file format or the store's wipe and import rules.

## Anti-goals

- **The dialog promises something that doesn't happen.** It must not say ratings are deleted from the server while no server call exists.
- **The server learns anything.** Export, import and delete make no request. Only `resources/js/app/data.ts` fetches.
- **A silent key change.** An import that would replace this device's rating key asks first. It never replaces the key by itself.
- **A passphrase typo locks someone out of their own backup.** Export asks for the passphrase twice.

## Constraints

- PWA: the 0.0.6 constraints still hold. That means a 390x844 layout, rem sizing, 44px touch targets, real `<button>` and `<a>` elements with accessible names, design-system components where one exists, status never shown by color alone, no emoji, and light mode only.
- Admin: Bootstrap 6 classes, no inline style or script (`tests/Feature/AdminAssetsTest.php`).
- Version: `package.json` is the only place the release flow bumps. It is in the Docker image already (`COPY . .`, not in `.dockerignore`).

## Approaches

### Admin version

| Approach | Trade-off |
|---|---|
| **A. `config('app.version')` read from `package.json` in `config/app.php` (picked)** | In production the entrypoint runs `config:cache` at container start, so the file is read once per deploy and never per request. Locally (no config cache) it's one small file read, which is fine. No build step and no new file. |
| B. Write a `VERSION` file in the Dockerfile | A second source of truth, and local dev needs its own path. |
| C. A cached helper (`Cache::rememberForever`) | Needs cache busting on every deploy. It goes stale if the cache survives a deploy. |

If `package.json` is missing or has no version, the value is `null` and the footer leaves the version out rather than failing the page.

### Delete and the waiting tab

`wipeEverything()` already resolves even while another tab blocks the database delete. Meanwhile `isDeletePending()` stays true. The store gets one new export, `whenWipeFinishes()`, a wrapper around `whenDeleteSettles()`, so the screen can wait for the delete to finish. Then it shows "Close other LezWatch tabs to finish." if that takes more than 3 seconds, and reloads to `/` once the delete settles. The other path, polling `isDeletePending()`, needs a timer for no gain.

### The destroyed-key gap

The store handles this, so no screen has to remember to. `getOrCreateIdentity()` records the wipe generation when it starts. When the attempt settles, it rejects with `StoreWipedError` if this tab began a wipe since then, or if another tab's wipe marked this one. That covers the "existing key" path, which today returns without any check. A signing screen (#10, later) treats `StoreWipedError` as "reload", which `App`'s reporter already does.

## The design

### Admin footer

- `config/app.php`: `'version' => ...` from `package.json`, which is `null` when unreadable.
- `resources/views/admin/footer.blade.php`, included from `layout.blade.php` after `<main>`. It's a `<footer>` with Bootstrap 6 utility classes matching the header (`border-top`, `bg-1`, the same `container admin-main` width) and a line like "LezWatch.TV admin · version 0.0.10".
- PHPUnit: the sign-in and dashboard pages both show the version from `package.json`. A missing version renders the footer without a version. `AdminAssetsTest` still passes.

### Routing and nav

- The router gets `{ name: 'settings' }` at `/settings`. Like Home, it needs `setupComplete`, otherwise it redirects to setup step 1.
- `BottomNav` gets a `current` prop and shows four items: Shows, Filters, Region, Settings. The current one has `aria-current="page"`. On Settings, Filters goes to Shows and opens the filter sheet there.
- The "Region and services" row and the nav's Region item open `/setup/1` in Save mode. Save returns to the screen that opened Region (Settings or Shows), using `history.state`. Today it always returns to Shows.

### Settings screen (`resources/js/app/screens/Settings.tsx`)

- The header has the toaster logo and "Settings", as in C4.
- **Region and services row:** names come from `loadAvailability()`. Offline, or before the list loads, the row shows only "Region and services", with no summary and no error.
- **Export:** opens a sheet with Passphrase and Confirm passphrase fields (at least 8 characters, as the store requires). Mismatch and too-short errors show inline. On success it downloads the file through an object URL and an `<a download>`, then shows "Backup saved."
- **Import:** reuses `RestoreSheet` with its wording changed for this context: "Restoring replaces everything on this device." If the store answers `key-change-needs-confirmation`, the sheet asks a second time, and only then retries with `allowKeyChange: true`. Proposed wording: "This backup has a different rating key from this device. Replace this device's key with the one in the backup?" On success, it reloads to Shows.
- **Delete my data:** opens a `role="alertdialog"`, with focus on Cancel and Escape to cancel, laid out as in C4. Delete everything runs `wipeEverything()`, then `whenWipeFinishes()`. While waiting, the dialog shows "Deleting…". After 3 seconds it adds "Close other LezWatch tabs to finish." When the delete settles, it reloads to `/`, which lands on setup step 1.

### Server delete (needs Mika's OK)

Proposed dialog body, local only and truthful:

> **Delete everything?**
> This removes your filters, watched list and ratings from this device. This can't be undone.

There is no server call. The hook for #19 is a single function in `resources/js/app/data.ts`, `deleteServerData(): Promise<void>`. Today it resolves at once, and its comment points to #19. The delete flow already awaits it before `wipeEverything()`, as the roadmap describes: server first, with a short timeout, then the local wipe. #19 fills in the body and puts back the server sentence in the dialog. #12's last acceptance box ("requests server-side deletion") moves to #19.

### Region offline after setup

`Region` reads the settings before it asks for the availability, so `setupComplete` is known even when `loadAvailability()` throws `OfflineError`. After setup, the offline screen has no progress and the button reads "Save" (disabled). It shows "You're offline, so the list of countries and services can't load. Connect to change your region." Before setup, it's unchanged.

## PRs, in order, each into `release/0.0.10`

1. **Admin footer with the version.**
2. **Region offline after setup.** It's small and touches only `Region.tsx`.
3. **Settings, backup and delete (#12)**, plus the `/settings` route, Region's return-to-opener, the identity fix and `whenWipeFinishes()`.

## Left to the builder

- The exact Bootstrap utility classes for the footer.
- The download, upload, trash and settings icons, which follow `results/icons.tsx`.
- The test layout, following the existing Vitest and PHPUnit files.
