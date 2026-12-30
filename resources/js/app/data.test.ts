import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getOrCreateIdentity, RatingsApiError } from '../store';
import { __resetForTests, closeDb } from '../store/db';
import { __resetRatingsForTests } from '../store/ratings';
import { deleteServerData, loadAvailability, loadCatalogue, OfflineError, withShowDefaults } from './data';
import type { Catalogue } from './types';

beforeEach(() => {
    closeDb();
    __resetForTests();
    __resetRatingsForTests();
});
afterEach(() => vi.unstubAllGlobals());

function stub(res: Response | Error) {
    const fn = vi.fn(async () => {
        if (res instanceof Error) throw res;
        return res;
    });
    vi.stubGlobal('fetch', fn);
    return fn;
}

it('reports fromCache when the worker marks the answer', async () => {
    stub(new Response('{"shows":[]}', { headers: { 'X-LWTV-Cache': 'hit' } }));
    expect(await loadCatalogue()).toEqual({ data: { shows: [], airing: [] }, fromCache: true });
});

it('reads a catalogue cached before airing existed as nothing airing', async () => {
    stub(new Response('{"shows":[]}', { headers: { 'X-LWTV-Cache': 'hit' } }));
    expect((await loadCatalogue()).data.airing).toEqual([]);
});

it('keeps the airing list WordPress sent', async () => {
    const entry = {
        show_id: 1,
        airs_at: '2027-01-01T05:00:00Z',
        air_date: '2027-01-01',
        season: 4,
        episode: 7,
        episode_title: 'Oops! All Berries',
        all_day: true,
    };
    stub(new Response(JSON.stringify({ shows: [{ id: 1 }], airing: [entry] })));
    expect((await loadCatalogue()).data.airing).toEqual([entry]);
});

it('withShowDefaults reads a trope without a known category as na', () => {
    const tropes = {
        '1': { slug: 'happy-ending', name: 'Happy Ending', category: 'good' },
        '2': { slug: 'coming-out', name: 'Coming Out' },
        '3': { slug: 'subtext', name: 'Subtext', category: 'meh' },
        '4': { slug: 'erasure', name: 'Erasure', category: null },
    };
    const out = withShowDefaults({ shows: [], terms: { tropes } } as unknown as Catalogue);
    expect(Object.values(out.terms.tropes).map((t) => t.category)).toEqual(['good', 'na', 'na', 'na']);
    expect(out.terms.tropes['2']).toEqual({ slug: 'coming-out', name: 'Coming Out', category: 'na' });
});

it('reads a show cached before we_love and seasons existed as not loved and unknown', async () => {
    stub(new Response('{"shows":[{"id":1},{"id":2,"we_love":true,"seasons":4}]}', { headers: { 'X-LWTV-Cache': 'hit' } }));
    const { data } = await loadCatalogue();
    expect(data.shows[0]).toEqual({ id: 1, we_love: false, seasons: null, added: null });
    expect(data.shows[1]).toEqual({ id: 2, we_love: true, seasons: 4, added: null });
});

it('reads a show without an added date as null, and keeps one that is there', async () => {
    stub(new Response('{"shows":[{"id":1},{"id":2,"added":"2024-03-18T14:02:11Z"},{"id":3,"added":null}]}'));
    const { data } = await loadCatalogue();
    expect(data.shows.map((s) => s.added)).toEqual([null, '2024-03-18T14:02:11Z', null]);
});

it('withShowDefaults reads an added value that is not a date as null', () => {
    const shows = [
        { id: 1, added: 'soon' },
        { id: 2, added: 1710770531 },
        { id: 3, added: '' },
        { id: 4, added: true },
        { id: 5, added: '2024-03-18T14:02:11.250Z' },
    ];
    const out = withShowDefaults({ shows } as unknown as Catalogue);
    expect(out.shows.map((s) => s.added)).toEqual([null, null, null, null, '2024-03-18T14:02:11.250Z']);
});

it('withShowDefaults turns values outside the contract into false and null', () => {
    const shows = [
        { id: 1, we_love: 'yes', seasons: 0 },
        { id: 2, we_love: 1, seasons: -1 },
        { id: 3, we_love: null, seasons: 2.5 },
        { id: 4, we_love: false, seasons: '3' },
    ];
    const out = withShowDefaults({ shows } as unknown as Catalogue);
    expect(out.shows.map((s) => [s.we_love, s.seasons])).toEqual([
        [false, null], [false, null], [false, null], [false, null],
    ]);
});

it('withShowDefaults leaves a catalogue without a shows list alone', () => {
    const odd = { data_version: 'x' } as unknown as Catalogue;
    expect(withShowDefaults(odd)).toBe(odd);
});

it('reports fromCache false without the header', async () => {
    stub(new Response('{"shows":{}}'));
    expect((await loadAvailability()).fromCache).toBe(false);
});

it('throws OfflineError when the network fails', async () => {
    stub(new TypeError('Failed to fetch'));
    await expect(loadCatalogue()).rejects.toBeInstanceOf(OfflineError);
});

it('throws an error naming the route on a bad status', async () => {
    stub(new Response('no', { status: 500 }));
    await expect(loadAvailability()).rejects.toThrow('/api/availability');
});

it('sends a bare request: no query string, no init, no headers', async () => {
    const fn = stub(new Response('{}'));
    await loadCatalogue();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0]).toEqual(['/api/shows']);
});

it('deleteServerData resolves without a request when this device has no key', async () => {
    const fetch = stub(new Response('{}'));
    await expect(deleteServerData()).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
});

it("deleteServerData sends a signed DELETE for this device's key", async () => {
    const identity = await getOrCreateIdentity();
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{"deleted":true}'));
    vi.stubGlobal('fetch', fetch);
    await expect(deleteServerData()).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/api/ratings');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body as string).publicKey).toBe(identity.publicKeyRaw);
});

it('deleteServerData rejects with the RatingsApiError when the server delete fails', async () => {
    await getOrCreateIdentity();
    stub(new TypeError('Failed to fetch'));
    const e = await deleteServerData().catch((err: unknown) => err);
    expect(e).toBeInstanceOf(RatingsApiError);
    expect(e).toMatchObject({ code: null, retryable: true });
});
