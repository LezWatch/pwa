import { expect, it } from 'vitest';
import { defaultSettings } from '../store';
import { parseRoute, resolveRoute } from './router';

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
    expect(parseRoute('/elsewhere')).toBeNull();
});
