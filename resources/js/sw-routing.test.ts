import { describe, expect, it } from 'vitest';
import { route } from './sw-routing.js';

const origin = 'https://pwa.example.test';
const at = (path: string) => origin + path;

describe('route', () => {
    it('sends navigations to the home and setup pages to the shell', () => {
        expect(route(at('/'), 'GET', null, origin)).toBe('shell');
        for (const step of ['1', '2', '3', '4']) {
            expect(route(at(`/setup/${step}`), 'GET', null, origin)).toBe('shell');
        }
    });

    it('leaves other pages to the network', () => {
        expect(route(at('/setup/5'), 'GET', null, origin)).toBe('network');
        expect(route(at('/setup/2/'), 'GET', null, origin)).toBe('network');
        expect(route(at('/setup'), 'GET', null, origin)).toBe('network');
        expect(route(at('/up'), 'GET', null, origin)).toBe('network');
        expect(route(at('/sw.js'), 'GET', null, origin)).toBe('network');
    });

    it('treats only the two bare data routes as data', () => {
        expect(route(at('/api/shows'), 'GET', null, origin)).toBe('data');
        expect(route(at('/api/availability'), 'GET', null, origin)).toBe('data');
        expect(route(at('/api/shows/'), 'GET', null, origin)).toBe('network');
        expect(route(at('/api/other'), 'GET', null, origin)).toBe('network');
    });

    it('never caches a URL with a query string', () => {
        expect(route(at('/api/shows?x=1'), 'GET', null, origin)).toBe('network');
        expect(route(at('/api/shows?'), 'GET', null, origin)).toBe('network');
        expect(route(at('/api/availability?region=US'), 'GET', null, origin)).toBe('network');
        expect(route(at('/?utm=1'), 'GET', null, origin)).toBe('network');
        expect(route(at('/setup/2?step=3'), 'GET', null, origin)).toBe('network');
    });

    it('leaves anything but GET to the network', () => {
        for (const method of ['POST', 'PUT', 'DELETE', 'HEAD', 'get']) {
            expect(route(at('/api/shows'), method, null, origin)).toBe('network');
            expect(route(at('/'), method, null, origin)).toBe('network');
        }
    });

    it('never caches the admin path', () => {
        expect(route(at('/secret-door/login'), 'GET', 'secret-door', origin)).toBe('network');
        expect(route(at('/secret-door'), 'GET', 'secret-door', origin)).toBe('network');
        expect(route(at('/secret-door/'), 'GET', 'secret-door', origin)).toBe('network');
    });

    it('never treats another origin as ours', () => {
        expect(route('https://elsewhere.example.test/', 'GET', null, origin)).toBe('network');
        expect(route('https://elsewhere.example.test/api/shows', 'GET', null, origin)).toBe('network');
        expect(route('http://pwa.example.test/api/shows', 'GET', null, origin)).toBe('network');
    });

    it('leaves a URL it cannot parse to the network', () => {
        expect(route('not a url', 'GET', null, origin)).toBe('network');
    });
});
