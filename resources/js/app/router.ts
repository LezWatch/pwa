import { useEffect, useState } from 'react';
import type { Settings } from '../store';

/** Setup's steps: region, genres, tropes, loved, safety, stars. */
export type SetupStep = 1 | 2 | 3 | 4 | 5 | 6;

export type Route =
    | { name: 'tonight' }
    | { name: 'shows' }
    | { name: 'tonight-new' }
    | { name: 'tonight-rewatch' }
    | { name: 'settings' }
    | { name: 'not-for-me' }
    | { name: 'help' }
    | { name: 'search' }
    | { name: 'show'; id: number }
    | { name: 'setup'; step: SetupStep };

export function parseRoute(pathname: string): Route | null {
    if (pathname === '/') return { name: 'tonight' };
    if (pathname === '/shows') return { name: 'shows' };
    if (pathname === '/tonight/new') return { name: 'tonight-new' };
    if (pathname === '/tonight/rewatch') return { name: 'tonight-rewatch' };
    if (pathname === '/settings') return { name: 'settings' };
    if (pathname === '/settings/not-for-me') return { name: 'not-for-me' };
    if (pathname === '/help') return { name: 'help' };
    if (pathname === '/search') return { name: 'search' };
    // The same shape the server and the service worker accept: no leading zero, no sign.
    const show = /^\/show\/([1-9]\d*)$/.exec(pathname);
    if (show) {
        const id = Number(show[1]);
        return Number.isSafeInteger(id) ? { name: 'show', id } : null;
    }
    const m = /^\/setup\/([1-6])$/.exec(pathname);
    return m ? { name: 'setup', step: Number(m[1]) as SetupStep } : null;
}

export function routePath(route: Route): string {
    if (route.name === 'tonight') return '/';
    if (route.name === 'shows') return '/shows';
    if (route.name === 'tonight-new') return '/tonight/new';
    if (route.name === 'tonight-rewatch') return '/tonight/rewatch';
    if (route.name === 'settings') return '/settings';
    if (route.name === 'not-for-me') return '/settings/not-for-me';
    if (route.name === 'help') return '/help';
    if (route.name === 'search') return '/search';
    if (route.name === 'show') return `/show/${route.id}`;
    return `/setup/${route.step}`;
}

/** Applies the redirects: unfinished setup goes to step 1, and later steps need a region. */
export function resolveRoute(route: Route, settings: Settings): Route {
    if (route.name !== 'setup') {
        return settings.setupComplete ? route : { name: 'setup', step: 1 };
    }
    if (route.step > 1 && settings.region === null) return { name: 'setup', step: 1 };
    return route;
}

/**
 * Moves to `route` and tells `useRoute`. With `replace`, the current history
 * entry is swapped instead of a new one added, which is how redirects go: the
 * route state must follow the URL, or a later `navigate` to the route the
 * redirect came from would look like no change at all.
 */
export function navigate(
    route: Route,
    { replace = false, state = null }: { replace?: boolean; state?: unknown } = {},
): void {
    if (replace) {
        history.replaceState(state, '', routePath(route));
    } else {
        history.pushState(state, '', routePath(route));
    }
    window.dispatchEvent(new PopStateEvent('popstate'));
}

/** The screen Region returns to after Save, from the state Settings opens it with. */
export type RegionOpener = 'shows' | 'settings';

export function regionOpener(): RegionOpener {
    return (history.state as { from?: unknown } | null)?.from === 'settings' ? 'settings' : 'shows';
}

/** The state a show is opened with from the list, so Back can return to that same entry. */
export const SHOW_FROM_LIST = { from: 'list' } as const;

/**
 * Leaves a show for the list. Opened from the list, it goes back in history,
 * so the list entry (and the place saved in it) comes back. Opened any other
 * way, such as a shared link, there may be no list behind it, so it opens one.
 */
export function backToList(): void {
    if ((history.state as { from?: unknown } | null)?.from === SHOW_FROM_LIST.from) history.back();
    else navigate({ name: 'shows' });
}

/** The state a show is opened with from Search, so its Back returns to the results. */
export const SHOW_FROM_SEARCH = { from: 'search' } as const;

/**
 * The state a show is opened with from another show's More like this, with that show's title for
 * the back link: `{ ...SHOW_FROM_SIMILAR, title }`. Back returns to that show's entry and place.
 */
export const SHOW_FROM_SIMILAR = { from: 'similar' } as const;

/** The state a show or a Tonight list is opened with from Tonight, so Back returns to its entry and place. */
export const SHOW_FROM_TONIGHT = { from: 'tonight' } as const;

/**
 * The state a show is opened with from Tonight or one of its lists: the screen's name and path,
 * for the show's back link. Back itself still goes back to that screen's entry and place.
 */
export const showFromTonight = (route: { name: 'tonight' | 'tonight-new' | 'tonight-rewatch' }) => ({
    ...SHOW_FROM_TONIGHT,
    title: route.name === 'tonight' ? 'This week' : route.name === 'tonight-new' ? 'Something new' : 'A comfort rewatch',
    path: routePath(route),
});

/** The state Shows you've loved is opened with from Something new, so Done returns there. */
export const LOVED_FROM_TONIGHT_NEW = { from: 'tonight-new' } as const;

/** The state Search is opened with from the list, so its Back returns to the list's place. */
export const SEARCH_FROM_LIST = { from: 'list' } as const;

const from = () => (history.state as { from?: unknown } | null)?.from;

/** The show page's own Back: to the list, search results, Tonight or show that opened it, else to a new list. */
export function backFromShow(): void {
    const f = from();
    if (f === SHOW_FROM_LIST.from || f === SHOW_FROM_SEARCH.from || f === SHOW_FROM_SIMILAR.from || f === SHOW_FROM_TONIGHT.from)
        history.back();
    else navigate({ name: 'shows' });
}

/** Leaves Search for the list. Opened from the list, it goes back to its entry and saved place. */
export function leaveSearch(): void {
    if (from() === SEARCH_FROM_LIST.from) history.back();
    else navigate({ name: 'shows' });
}

const current = (): Route => parseRoute(location.pathname) ?? { name: 'tonight' };

export function useRoute(): Route {
    const [route, setRoute] = useState<Route>(current);
    useEffect(() => {
        const onPop = () => setRoute(current());
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, []);
    return route;
}
