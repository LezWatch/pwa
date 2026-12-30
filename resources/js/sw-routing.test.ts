import { describe, expect, it } from 'vitest';
import { route } from './sw-routing.js';

const origin = 'https://pwa.example.test';
const at = (path: string) => origin + path;

describe('route', () => {
    it('sends navigations to the home and setup pages to the shell', () => {
        expect(route(at('/'), 'GET', null, origin)).toBe('shell');
        for (const step of ['1', '2', '3', '4', '5', '6']) {
            expect(route(at(`/setup/${step}`), 'GET', null, origin)).toBe('shell');
        }
        expect(route(at('/settings'), 'GET', null, origin)).toBe('shell');
        expect(route(at('/help'), 'GET', null, origin)).toBe('shell');
        expect(route(at('/settings/not-for-me'), 'GET', null, origin)).toBe('shell');
        expect(route(at('/search'), 'GET', null, origin)).toBe('shell');
        expect(route(at('/show/90001'), 'GET', null, origin)).toBe('shell');
        expect(route(at('/show/1'), 'GET', null, origin)).toBe('shell');
        expect(route(at('/shows'), 'GET', null, origin)).toBe('shell');
        expect(route(at('/tonight/new'), 'GET', null, origin)).toBe('shell');
        expect(route(at('/tonight/rewatch'), 'GET', null, origin)).toBe('shell');
    });

    it('leaves other pages to the network', () => {
        expect(route(at('/setup/7'), 'GET', null, origin)).toBe('network');
        expect(route(at('/setup/2/'), 'GET', null, origin)).toBe('network');
        expect(route(at('/setup'), 'GET', null, origin)).toBe('network');
        expect(route(at('/settings/'), 'GET', null, origin)).toBe('network');
        expect(route(at('/settingsx'), 'GET', null, origin)).toBe('network');
        expect(route(at('/settings/other'), 'GET', null, origin)).toBe('network');
        expect(route(at('/settings/not-for-me/'), 'GET', null, origin)).toBe('network');
        expect(route(at('/search/'), 'GET', null, origin)).toBe('network');
        expect(route(at('/help/'), 'GET', null, origin)).toBe('network');
        expect(route(at('/helpx'), 'GET', null, origin)).toBe('network');
        expect(route(at('/show'), 'GET', null, origin)).toBe('network');
        expect(route(at('/show/'), 'GET', null, origin)).toBe('network');
        expect(route(at('/show/0'), 'GET', null, origin)).toBe('network');
        expect(route(at('/show/012'), 'GET', null, origin)).toBe('network');
        expect(route(at('/show/abc'), 'GET', null, origin)).toBe('network');
        expect(route(at('/show/1/'), 'GET', null, origin)).toBe('network');
        expect(route(at('/tonight'), 'GET', null, origin)).toBe('network');
        expect(route(at('/up'), 'GET', null, origin)).toBe('network');
        expect(route(at('/sw.js'), 'GET', null, origin)).toBe('network');
    });

    it('never caches the ratings routes, so the challenge is always fresh and POSTs pass through', () => {
        expect(route(at('/api/enroll/challenge'), 'GET', null, origin)).toBe('network');
        expect(route(at('/api/enroll'), 'POST', null, origin)).toBe('network');
        expect(route(at('/api/ratings'), 'POST', null, origin)).toBe('network');
        expect(route(at('/api/ratings'), 'DELETE', null, origin)).toBe('network');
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

    describe('pre-cached files', () => {
        const files = ['/manifest.webmanifest', '/icons/icon-192.png', '/build/assets/main-abc.js'];

        it('serves a listed file as static', () => {
            expect(route(at('/build/assets/main-abc.js'), 'GET', null, origin, files)).toBe('static');
            expect(route(at('/manifest.webmanifest'), 'GET', null, origin, files)).toBe('static');
            expect(route(at('/icons/icon-192.png'), 'GET', null, origin, files)).toBe('static');
        });

        it('leaves a listed file with a query string to the network', () => {
            expect(route(at('/build/assets/main-abc.js?v=1'), 'GET', null, origin, files)).toBe('network');
            expect(route(at('/build/assets/main-abc.js?'), 'GET', null, origin, files)).toBe('network');
        });

        it('leaves a build file that is not listed to the network', () => {
            expect(route(at('/build/assets/other-def.js'), 'GET', null, origin, files)).toBe('network');
            expect(route(at('/build/assets/main-abc.js'), 'GET', null, origin)).toBe('network');
        });

        it('leaves anything but GET of a listed file to the network', () => {
            expect(route(at('/build/assets/main-abc.js'), 'POST', null, origin, files)).toBe('network');
            expect(route(at('/build/assets/main-abc.js'), 'HEAD', null, origin, files)).toBe('network');
        });

        it('keeps the earlier rules first', () => {
            const listed = [...files, '/', '/secret-door/login', '/api/shows'];
            expect(route(at('/'), 'GET', null, origin, listed)).toBe('shell');
            expect(route(at('/secret-door/login'), 'GET', 'secret-door', origin, listed)).toBe('network');
            expect(route(at('/api/shows'), 'GET', null, origin, listed)).toBe('data');
            expect(route('https://elsewhere.example.test/build/assets/main-abc.js', 'GET', null, origin, files)).toBe('network');
        });
    });
});
