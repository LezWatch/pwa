import { expect, it } from 'vitest';
import { newAddress, onOldAddress } from './move';

it('knows the old address, and only that one', () => {
    expect(onOldAddress('pwa.lezwatchtv.com')).toBe(true);
    expect(onOldAddress('lezwatchtv.app')).toBe(false);
    expect(onOldAddress('localhost')).toBe(false);
    // A look-alike isn't the old address.
    expect(onOldAddress('pwa.lezwatchtv.com.example')).toBe(false);
});

it('keeps the page when moving to the new address', () => {
    expect(newAddress('/')).toBe('https://lezwatchtv.app/');
    expect(newAddress('/show/42')).toBe('https://lezwatchtv.app/show/42');
    expect(newAddress('/setup/3')).toBe('https://lezwatchtv.app/setup/3');
});
