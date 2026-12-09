import { expect, it } from 'vitest';
import { lezwatchUrl } from './showLink';

it('accepts a show page on lezwatchtv.com', () => {
    expect(lezwatchUrl('https://lezwatchtv.com/show/the-lantern-years/')).toBe(
        'https://lezwatchtv.com/show/the-lantern-years/',
    );
    // Host case doesn't matter; the parsed form comes back.
    expect(lezwatchUrl('https://LezWatchTV.com/show/x/')).toBe('https://lezwatchtv.com/show/x/');
});

it.each([
    ['missing', undefined],
    ['null', null],
    ['empty', ''],
    ['not a URL', 'show/the-lantern-years'],
    ['not a string', 42],
    ['http, not https', 'http://lezwatchtv.com/show/x/'],
    ['another site', 'https://example.com/show/x/'],
    ['a lookalike host', 'https://lezwatchtv.com.evil.example/show/x/'],
    ['a subdomain', 'https://www.lezwatchtv.com/show/x/'],
    ['credentials before the host', 'https://lezwatchtv.com@evil.example/show/x/'],
    ['a username', 'https://someone@lezwatchtv.com/show/x/'],
    ['a port', 'https://lezwatchtv.com:8443/show/x/'],
    ['a script URL', 'javascript:alert(1)//lezwatchtv.com'],
])('refuses %s', (_, url) => {
    expect(lezwatchUrl(url)).toBeNull();
});
