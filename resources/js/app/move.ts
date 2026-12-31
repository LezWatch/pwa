// The app moved from pwa.lezwatchtv.com to lezwatchtv.app in 1.3.0. A browser keeps each
// address's data apart, so nothing comes along by itself: on the old address the app
// sends anyone with nothing to move straight on, and shows everyone else how to move.
// See docs/runbooks/deploy.md, section 9.

export const OLD_HOST = 'pwa.lezwatchtv.com';
export const NEW_ORIGIN = 'https://lezwatchtv.app';

/** True on the old address. Takes the host so tests needn't change jsdom's location. */
export function onOldAddress(host: string = location.hostname): boolean {
    return host === OLD_HOST;
}

/** The same page on the new address. The query string and hash are dropped: the app uses neither. */
export function newAddress(path: string = location.pathname): string {
    return NEW_ORIGIN + (path.startsWith('/') ? path : '/');
}

/** Sends the browser to the same page on the new address, without an entry for the old one. */
export function goToNewAddress(): void {
    location.replace(newAddress());
}
