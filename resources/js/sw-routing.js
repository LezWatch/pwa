// Which requests the service worker handles. A pure function, so the host's
// tests can check it. SwController serves this file inside /sw.js with the
// `export ` keyword removed, because a classic worker script can't import.

const DATA_ROUTES = ['/api/shows', '/api/availability'];
const SHELL_ROUTE = /^\/(setup\/[1-6]|settings|settings\/not-for-me|help|search|shows|tonight\/(new|rewatch)|show\/[1-9]\d*)?$/;

/**
 * @param {string} url The request's full URL.
 * @param {string} method The request's method.
 * @param {string | null} adminPath The admin's path without slashes, or null when the admin is off.
 * @param {string} origin The worker's own origin.
 * @param {string[]} [staticFiles] Root-relative paths the worker pre-cached (BUILD.files without `/`).
 * @returns {'shell' | 'data' | 'static' | 'network'} 'shell' for the app's pages, 'data' for the
 *   two catalogue routes, 'static' for a pre-cached file, and 'network' for everything else,
 *   which the worker leaves alone.
 */
export function route(url, method, adminPath, origin, staticFiles = []) {
    if (method !== 'GET') return 'network';

    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return 'network';
    }

    // Another site, or anything with a query string (even an empty one), is never cached.
    if (parsed.origin !== origin || url.includes('?')) return 'network';

    const path = parsed.pathname;
    if (adminPath && (path === `/${adminPath}` || path.startsWith(`/${adminPath}/`))) return 'network';
    if (DATA_ROUTES.includes(path)) return 'data';
    if (SHELL_ROUTE.test(path)) return 'shell';
    if (staticFiles.includes(path)) return 'static';
    return 'network';
}
