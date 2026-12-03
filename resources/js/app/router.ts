import { useEffect, useState } from 'react';
import type { Settings } from '../store';

export type Route = { name: 'home' } | { name: 'settings' } | { name: 'setup'; step: 1 | 2 | 3 | 4 };

export function parseRoute(pathname: string): Route | null {
    if (pathname === '/') return { name: 'home' };
    if (pathname === '/settings') return { name: 'settings' };
    const m = /^\/setup\/([1-4])$/.exec(pathname);
    return m ? { name: 'setup', step: Number(m[1]) as 1 | 2 | 3 | 4 } : null;
}

export function routePath(route: Route): string {
    if (route.name === 'home') return '/';
    if (route.name === 'settings') return '/settings';
    return `/setup/${route.step}`;
}

/** Applies the redirects: unfinished setup goes to step 1, and later steps need a region. */
export function resolveRoute(route: Route, settings: Settings): Route {
    if (route.name === 'home' || route.name === 'settings') {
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
export type RegionOpener = 'home' | 'settings';

export function regionOpener(): RegionOpener {
    return (history.state as { from?: unknown } | null)?.from === 'settings' ? 'settings' : 'home';
}

const current = (): Route => parseRoute(location.pathname) ?? { name: 'home' };

export function useRoute(): Route {
    const [route, setRoute] = useState<Route>(current);
    useEffect(() => {
        const onPop = () => setRoute(current());
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, []);
    return route;
}
