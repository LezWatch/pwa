// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { defaultSettings } from '../store';
import { navigate, parseRoute, regionOpener, resolveRoute, routePath } from './router';

const fresh = defaultSettings();
const done = { ...defaultSettings(), setupComplete: true, region: 'US' };

it('sends home to setup 1 until setup is complete', () => {
    expect(resolveRoute({ name: 'home' }, fresh)).toEqual({ name: 'setup', step: 1 });
});

it('sends a later step to setup 1 when no region is chosen', () => {
    expect(resolveRoute({ name: 'setup', step: 3 }, fresh)).toEqual({ name: 'setup', step: 1 });
});

it('keeps step 2 once a region is set', () => {
    const s = { ...fresh, region: 'US' };
    expect(resolveRoute({ name: 'setup', step: 2 }, s)).toEqual({ name: 'setup', step: 2 });
});

it('keeps home when setup is complete', () => {
    expect(resolveRoute({ name: 'home' }, done)).toEqual({ name: 'home' });
});

it('parses known paths and rejects unknown ones', () => {
    expect(parseRoute('/')).toEqual({ name: 'home' });
    expect(parseRoute('/setup/4')).toEqual({ name: 'setup', step: 4 });
    expect(parseRoute('/setup/9')).toBeNull();
    expect(parseRoute('/settings')).toEqual({ name: 'settings' });
    expect(parseRoute('/settings/')).toBeNull();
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

it('round-trips the settings path', () => {
    expect(routePath({ name: 'settings' })).toBe('/settings');
    expect(parseRoute(routePath({ name: 'settings' }))).toEqual({ name: 'settings' });
});

it('navigate carries state, and regionOpener reads where Region was opened from', () => {
    navigate({ name: 'setup', step: 1 }, { state: { from: 'settings' } });
    expect(regionOpener()).toBe('settings');
    navigate({ name: 'setup', step: 1 });
    expect(history.state).toBeNull();
    expect(regionOpener()).toBe('home');
    history.replaceState({ from: 'elsewhere' }, '', '/setup/1');
    expect(regionOpener()).toBe('home');
});
