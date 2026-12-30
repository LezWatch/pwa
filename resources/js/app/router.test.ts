// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { defaultSettings } from '../store';
import {
    backFromShow,
    backToList,
    leaveSearch,
    navigate,
    parseRoute,
    regionOpener,
    resolveRoute,
    routePath,
    SEARCH_FROM_LIST,
    SHOW_FROM_LIST,
    SHOW_FROM_SEARCH,
    SHOW_FROM_SIMILAR,
    SHOW_FROM_TONIGHT,
} from './router';

const fresh = defaultSettings();
const done = { ...defaultSettings(), setupComplete: true, region: 'US' };

it('sends Tonight to setup 1 until setup is complete', () => {
    expect(resolveRoute({ name: 'tonight' }, fresh)).toEqual({ name: 'setup', step: 1 });
});

it('sends a later step to setup 1 when no region is chosen', () => {
    expect(resolveRoute({ name: 'setup', step: 3 }, fresh)).toEqual({ name: 'setup', step: 1 });
});

it('sends step 6 to setup 1 when no region is chosen, and keeps it once one is', () => {
    expect(resolveRoute({ name: 'setup', step: 6 }, fresh)).toEqual({ name: 'setup', step: 1 });
    expect(resolveRoute({ name: 'setup', step: 6 }, { ...fresh, region: 'US' })).toEqual({ name: 'setup', step: 6 });
});

it('leaves people who finished setup where they are', () => {
    expect(resolveRoute({ name: 'settings' }, done)).toEqual({ name: 'settings' });
    expect(resolveRoute({ name: 'show', id: 5 }, done)).toEqual({ name: 'show', id: 5 });
});

it('keeps step 2 once a region is set', () => {
    const s = { ...fresh, region: 'US' };
    expect(resolveRoute({ name: 'setup', step: 2 }, s)).toEqual({ name: 'setup', step: 2 });
});

it('keeps Tonight when setup is complete', () => {
    expect(resolveRoute({ name: 'tonight' }, done)).toEqual({ name: 'tonight' });
});

it('parses known paths and rejects unknown ones', () => {
    expect(parseRoute('/')).toEqual({ name: 'tonight' });
    expect(parseRoute('/setup/4')).toEqual({ name: 'setup', step: 4 });
    expect(parseRoute('/setup/5')).toEqual({ name: 'setup', step: 5 });
    expect(parseRoute('/setup/6')).toEqual({ name: 'setup', step: 6 });
    expect(parseRoute('/setup/7')).toBeNull();
    expect(parseRoute('/setup/9')).toBeNull();
    expect(parseRoute('/settings')).toEqual({ name: 'settings' });
    expect(parseRoute('/settings/')).toBeNull();
    expect(parseRoute('/help')).toEqual({ name: 'help' });
    expect(parseRoute('/help/')).toBeNull();
    expect(parseRoute('/elsewhere')).toBeNull();
});

it('navigate with replace swaps the history entry and tells useRoute', () => {
    history.replaceState(null, '', '/setup/2');
    const before = history.length;
    let popped = 0;
    const onPop = () => popped++;
    window.addEventListener('popstate', onPop);
    navigate({ name: 'setup', step: 1 }, { replace: true });
    window.removeEventListener('popstate', onPop);
    expect(location.pathname).toBe('/setup/1');
    expect(history.length).toBe(before);
    expect(popped).toBe(1);
});

it('sends settings to setup 1 until setup is complete, and keeps it after', () => {
    expect(resolveRoute({ name: 'settings' }, fresh)).toEqual({ name: 'setup', step: 1 });
    expect(resolveRoute({ name: 'settings' }, done)).toEqual({ name: 'settings' });
});

it('sends help to setup 1 until setup is complete, and keeps it after', () => {
    expect(resolveRoute({ name: 'help' }, fresh)).toEqual({ name: 'setup', step: 1 });
    expect(resolveRoute({ name: 'help' }, done)).toEqual({ name: 'help' });
});

it('round-trips the help path', () => {
    expect(routePath({ name: 'help' })).toBe('/help');
    expect(parseRoute(routePath({ name: 'help' }))).toEqual({ name: 'help' });
});

it('round-trips the settings path', () => {
    expect(routePath({ name: 'settings' })).toBe('/settings');
    expect(parseRoute(routePath({ name: 'settings' }))).toEqual({ name: 'settings' });
});

it('navigate carries state, and regionOpener reads where Region was opened from', () => {
    navigate({ name: 'setup', step: 1 }, { state: { from: 'settings' } });
    expect(regionOpener()).toBe('settings');
    navigate({ name: 'setup', step: 1 });
    expect(history.state).toBeNull();
    expect(regionOpener()).toBe('shows');
    history.replaceState({ from: 'elsewhere' }, '', '/setup/1');
    expect(regionOpener()).toBe('shows');
});

it('parses a show path with a positive whole-number id', () => {
    expect(parseRoute('/show/90001')).toEqual({ name: 'show', id: 90001 });
    expect(routePath({ name: 'show', id: 90001 })).toBe('/show/90001');
    for (const bad of ['/show', '/show/', '/show/0', '/show/012', '/show/-1', '/show/1.5', '/show/abc', '/show/1/', '/show/99999999999999999']) {
        expect(parseRoute(bad)).toBeNull();
    }
});

it('sends a show to setup 1 until setup is complete, and keeps it after', () => {
    expect(resolveRoute({ name: 'show', id: 5 }, fresh)).toEqual({ name: 'setup', step: 1 });
    expect(resolveRoute({ name: 'show', id: 5 }, done)).toEqual({ name: 'show', id: 5 });
});

it('backToList goes back when the list opened the show, and to the list otherwise', () => {
    history.replaceState(null, '', '/');
    navigate({ name: 'show', id: 90001 }, { state: SHOW_FROM_LIST });
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    backToList();
    expect(back).toHaveBeenCalledOnce();
    expect(location.pathname).toBe('/show/90001');

    history.replaceState(null, '', '/show/90001');
    backToList();
    expect(back).toHaveBeenCalledOnce();
    expect(location.pathname).toBe('/shows');
    back.mockRestore();
});

it('round-trips the Search path, and needs finished setup', () => {
    expect(parseRoute('/search')).toEqual({ name: 'search' });
    expect(routePath({ name: 'search' })).toBe('/search');
    expect(parseRoute('/search/')).toBeNull();
    expect(resolveRoute({ name: 'search' }, fresh)).toEqual({ name: 'setup', step: 1 });
    expect(resolveRoute({ name: 'search' }, done)).toEqual({ name: 'search' });
});

it('backFromShow goes back when the list, search, Tonight or a suggested show opened the show, and the list otherwise', () => {
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    for (const state of [SHOW_FROM_LIST, SHOW_FROM_SEARCH, SHOW_FROM_TONIGHT, { ...SHOW_FROM_SIMILAR, title: 'The Lantern Years' }]) {
        history.replaceState(state, '', '/show/90001');
        backFromShow();
    }
    expect(back).toHaveBeenCalledTimes(4);
    history.replaceState(null, '', '/show/90001');
    backFromShow();
    expect(back).toHaveBeenCalledTimes(4);
    expect(location.pathname).toBe('/shows');
    back.mockRestore();
});

it('leaveSearch goes back when the list opened search, and the list otherwise', () => {
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    history.replaceState({ ...SEARCH_FROM_LIST, search: { query: 'x' } }, '', '/search');
    leaveSearch();
    expect(back).toHaveBeenCalledOnce();
    history.replaceState({ search: { query: 'x' } }, '', '/search');
    leaveSearch();
    expect(back).toHaveBeenCalledOnce();
    expect(location.pathname).toBe('/shows');
    back.mockRestore();
});

it('round-trips the Not for me path, and needs finished setup', () => {
    expect(parseRoute('/settings/not-for-me')).toEqual({ name: 'not-for-me' });
    expect(routePath({ name: 'not-for-me' })).toBe('/settings/not-for-me');
    expect(parseRoute('/settings/not-for-me/')).toBeNull();
    expect(parseRoute('/settings/other')).toBeNull();
    expect(resolveRoute({ name: 'not-for-me' }, fresh)).toEqual({ name: 'setup', step: 1 });
    expect(resolveRoute({ name: 'not-for-me' }, done)).toEqual({ name: 'not-for-me' });
});

it('parses and round-trips Tonight, the list and the two Tonight screens', () => {
    const routes = [
        ['/', { name: 'tonight' }],
        ['/shows', { name: 'shows' }],
        ['/tonight/new', { name: 'tonight-new' }],
        ['/tonight/rewatch', { name: 'tonight-rewatch' }],
    ] as const;
    for (const [path, route] of routes) {
        expect(parseRoute(path)).toEqual(route);
        expect(routePath(route)).toBe(path);
    }
    expect(parseRoute('/tonight')).toBeNull();
});
