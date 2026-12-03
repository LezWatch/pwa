import { afterEach, expect, it, vi } from 'vitest';
import { deleteServerData, loadAvailability, loadCatalogue, OfflineError } from './data';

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
    expect(await loadCatalogue()).toEqual({ data: { shows: [] }, fromCache: true });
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

it('deleteServerData resolves without a request until the ratings service exists (#19)', async () => {
    const fetch = stub(new Response('{}'));
    await expect(deleteServerData()).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
});
