// Runs the served worker (sw-routing.js plus sw.js, as SwController joins
// them) against fake caches, fetch and clients, to check its handlers.
import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import routingSource from './sw-routing.js?raw';
import workerSource from './sw.js?raw';

const ORIGIN = 'https://pwa.example.test';
const BUILD = { version: 'v1', files: ['/', '/manifest.webmanifest', '/build/assets/main.js'] };

const abs = (url: string) => new URL(url, ORIGIN).href;

class WorkerRequest extends Request {
    constructor(input: string | Request, init?: RequestInit) {
        super(typeof input === 'string' ? abs(input) : input, init);
    }
}

class FakeCache {
    entries = new Map<string, Response>();
    async match(key: string | Request) {
        return this.entries.get(abs(typeof key === 'string' ? key : key.url))?.clone();
    }
    async put(key: string | Request, response: Response) {
        this.entries.set(abs(typeof key === 'string' ? key : key.url), response);
    }
    async addAll(requests: Request[]) {
        for (const request of requests) {
            const response = await worker.fetch(request);
            if (!response.ok) throw new TypeError(`addAll: ${request.url} answered ${response.status}`);
            await this.put(request, response);
        }
    }
}

class FakeCacheStorage {
    stores = new Map<string, FakeCache>();
    async open(name: string) {
        if (!this.stores.has(name)) this.stores.set(name, new FakeCache());
        return this.stores.get(name)!;
    }
    async keys() {
        return [...this.stores.keys()];
    }
    async delete(name: string) {
        return this.stores.delete(name);
    }
}

type Handler = (event: unknown) => void;

let worker: {
    handlers: Map<string, Handler>;
    caches: FakeCacheStorage;
    fetch: Mock<(request: Request) => Promise<Response>>;
    posted: unknown[];
    skipWaiting: Mock<() => void>;
    active: object | null;
};

function load(adminPath: string | null = 'secret-door') {
    // As SwController builds it: the globals, the routing without `export `, then the worker.
    const routing = routingSource.replace(/^export\s+/gm, '');
    const body = `const BUILD = ${JSON.stringify(BUILD)};\nconst ADMIN_PATH = ${JSON.stringify(adminPath)};\n${routing}\n${workerSource}`;

    const self = {
        location: new URL(ORIGIN + '/sw.js'),
        registration: {
            get active() {
                return worker.active;
            },
        },
        clients: { matchAll: async () => [{ postMessage: (m: unknown) => worker.posted.push(m) }] },
        addEventListener: (type: string, handler: Handler) => worker.handlers.set(type, handler),
        skipWaiting: worker.skipWaiting,
    };
    // The worker's globals are parameters, so they shadow the test's own.
    const globals = {
        self,
        caches: worker.caches,
        fetch: (input: string | Request, init?: RequestInit) => worker.fetch(new WorkerRequest(input, init)),
        console: { warn: () => {} },
        Request: WorkerRequest,
    };
    new Function(...Object.keys(globals), body)(...Object.values(globals));
}

function extendable() {
    const pending: Promise<unknown>[] = [];
    return { pending, waitUntil: (p: Promise<unknown>) => pending.push(p) };
}

async function install() {
    const event = extendable();
    worker.handlers.get('install')!(event);
    await Promise.all(event.pending);
}

async function activate() {
    const event = extendable();
    worker.handlers.get('activate')!(event);
    await Promise.all(event.pending);
}

/** Dispatches a fetch event. `response` is undefined when the worker left it to the network. */
async function dispatch(url: string, init: RequestInit & { mode?: RequestMode } = {}) {
    const { mode = 'cors', ...rest } = init;
    const request = new WorkerRequest(url, rest);
    // A navigation's mode can't be set through the constructor.
    Object.defineProperty(request, 'mode', { value: mode });
    let answer: Promise<Response> | undefined;
    const event = {
        ...extendable(),
        request,
        respondWith: (p: Promise<Response>) => {
            answer = p;
        },
    };
    worker.handlers.get('fetch')!(event);
    const response = answer ? await answer : undefined;
    await Promise.all(event.pending);
    return response;
}

function json(body: unknown, etag: string) {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json', ETag: etag } });
}

beforeEach(() => {
    worker = {
        handlers: new Map(),
        caches: new FakeCacheStorage(),
        fetch: vi.fn(async (request: Request) => {
            const path = new URL(request.url).pathname;
            if (path === '/api/shows') return json({ shows: 1 }, '"s1"');
            if (path === '/api/availability') return json({ regions: 1 }, '"a1"');
            return new Response(`body of ${path}`, { status: 200 });
        }),
        posted: [],
        skipWaiting: vi.fn(),
        active: null,
    };
    load();
});

it('pre-caches the build and, on the first install, the two data routes', async () => {
    await install();

    const shell = await worker.caches.open('lwtv-shell-v1');
    expect([...shell.entries.keys()].sort()).toEqual(BUILD.files.map(abs).sort());
    // Past the HTTP cache, so the shell page matches this build.
    for (const call of worker.fetch.mock.calls.filter(([r]) => BUILD.files.map(abs).includes(r.url))) {
        expect(call[0].cache).toBe('reload');
    }

    const data = await worker.caches.open('lwtv-data');
    expect([...data.entries.keys()].sort()).toEqual([abs('/api/availability'), abs('/api/shows')]);
});

it('does not fetch the data routes when updating an existing worker', async () => {
    worker.active = {};
    await install();

    expect(worker.caches.stores.has('lwtv-data')).toBe(false);
    expect(worker.fetch.mock.calls.map(([r]) => new URL(r.url).pathname)).not.toContain('/api/shows');
});

it('still installs when the data routes fail on the first install', async () => {
    worker.fetch.mockImplementation(async (request: Request) => {
        if (new URL(request.url).pathname.startsWith('/api/')) throw new TypeError('offline');
        return new Response('ok');
    });

    await expect(install()).resolves.toBeUndefined();
    expect((await worker.caches.open('lwtv-shell-v1')).entries.size).toBe(BUILD.files.length);
});

it('fails the install when a build file is missing, so the current worker stays', async () => {
    worker.fetch.mockImplementation(async (request: Request) =>
        new URL(request.url).pathname === '/build/assets/main.js' ? new Response('', { status: 404 }) : new Response('ok'),
    );

    await expect(install()).rejects.toThrow();
});

it('deletes only the other shell caches on activate', async () => {
    await worker.caches.open('lwtv-shell-old');
    await worker.caches.open('lwtv-shell-v1');
    await worker.caches.open('lwtv-data');
    await worker.caches.open('someone-else');

    await activate();

    expect((await worker.caches.keys()).sort()).toEqual(['lwtv-data', 'lwtv-shell-v1', 'someone-else']);
});

it('calls skipWaiting only for the skip-waiting message', () => {
    worker.handlers.get('message')!({ data: { type: 'something-else' } });
    worker.handlers.get('message')!({ data: null });
    expect(worker.skipWaiting).not.toHaveBeenCalled();

    worker.handlers.get('message')!({ data: { type: 'skip-waiting' } });
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
});

it('leaves the admin, query strings, other methods and other origins to the network', async () => {
    for (const [url, init] of [
        ['/secret-door/login', { mode: 'navigate' }],
        ['/api/shows?x=1', {}],
        ['/api/shows', { method: 'POST' }],
        ['https://elsewhere.example.test/api/shows', {}],
        ['/build/assets/main.js?v=1', {}],
        ['/build/assets/not-listed.js', {}],
    ] as const) {
        expect(await dispatch(url, init as RequestInit)).toBeUndefined();
    }
    expect(worker.caches.stores.size).toBe(0);
});

it('opens offline after one visit: the shell page and the build files come from the cache', async () => {
    await install();
    worker.fetch.mockClear();
    worker.fetch.mockRejectedValue(new TypeError('offline'));

    const page = await dispatch('/', { mode: 'navigate' });
    expect(await page!.text()).toBe('body of /');

    const script = await dispatch('/build/assets/main.js');
    expect(await script!.text()).toBe('body of /build/assets/main.js');

    const manifest = await dispatch('/manifest.webmanifest');
    expect(await manifest!.text()).toBe('body of /manifest.webmanifest');

    // Only the shell's network-first attempt went out; the build files never did.
    expect(worker.fetch.mock.calls.map(([r]) => new URL(r.url).pathname)).toEqual(['/']);
});

it('serves a listed file from the network when the cache lacks it, without storing it', async () => {
    await install();
    const shell = await worker.caches.open('lwtv-shell-v1');
    shell.entries.delete(abs('/build/assets/main.js'));
    worker.fetch.mockImplementation(async () => new Response('from the network'));

    const script = await dispatch('/build/assets/main.js');

    expect(await script!.text()).toBe('from the network');
    expect(await shell.match('/build/assets/main.js')).toBeUndefined();
});

it('serves navigations from the network when it answers', async () => {
    await install();
    const response = await dispatch('/setup/2', { mode: 'navigate' });
    expect(await response!.text()).toBe('body of /setup/2');
});

it('falls back to the cached shell page when the network fails', async () => {
    await install();
    worker.fetch.mockRejectedValue(new TypeError('offline'));

    const response = await dispatch('/setup/3', { mode: 'navigate' });
    expect(await response!.text()).toBe('body of /');
});

it('serves a show page from the cached shell when offline', async () => {
    await install();
    worker.fetch.mockRejectedValue(new TypeError('offline'));

    const response = await dispatch('/show/90001', { mode: 'navigate' });
    expect(await response!.text()).toBe('body of /');
});

it('falls back to the cached shell page after 3 seconds', async () => {
    await install();
    vi.useFakeTimers();
    try {
        worker.fetch.mockImplementation(() => new Promise(() => {}));
        const answer = dispatch('/', { mode: 'navigate' });
        await vi.advanceTimersByTimeAsync(3000);
        expect(await (await answer)!.text()).toBe('body of /');
    } finally {
        vi.useRealTimers();
    }
});

it('leaves non-navigation requests for shell paths to the network', async () => {
    await install();
    expect(await dispatch('/', { mode: 'cors' })).toBeUndefined();
});

it('answers data from the cache with the hit header, and revalidates with the ETag', async () => {
    await install();
    worker.fetch.mockClear();
    worker.fetch.mockImplementation(async () => new Response(null, { status: 304 }));

    const response = await dispatch('/api/shows');

    expect(response!.headers.get('X-LWTV-Cache')).toBe('hit');
    expect(await response!.json()).toEqual({ shows: 1 });
    expect(worker.fetch).toHaveBeenCalledTimes(1);
    const revalidation = worker.fetch.mock.calls[0][0] as Request;
    expect(revalidation.url).toBe(abs('/api/shows'));
    expect(revalidation.headers.get('If-None-Match')).toBe('"s1"');
    // Nothing else is added to the request.
    expect([...revalidation.headers.keys()]).toEqual(['if-none-match']);
    expect(worker.posted).toEqual([]);
});

it('stores a changed copy and tells the open pages', async () => {
    await install();
    worker.fetch.mockImplementation(async () => json({ shows: 2 }, '"s2"'));

    await dispatch('/api/shows');

    expect(worker.posted).toEqual([{ type: 'data-updated', route: '/api/shows' }]);
    const stored = await (await worker.caches.open('lwtv-data')).match('/api/shows');
    expect(await stored!.json()).toEqual({ shows: 2 });

    // The next answer is the new copy.
    worker.fetch.mockImplementation(async () => new Response(null, { status: 304 }));
    expect(await (await dispatch('/api/shows'))!.json()).toEqual({ shows: 2 });
});

it('does not announce a 200 that carries the same ETag', async () => {
    await install();
    worker.fetch.mockImplementation(async () => json({ shows: 1 }, '"s1"'));

    await dispatch('/api/shows');

    expect(worker.posted).toEqual([]);
});

it('keeps the cached copy when revalidation fails', async () => {
    await install();
    worker.fetch.mockRejectedValue(new TypeError('offline'));

    const response = await dispatch('/api/availability');

    expect(await response!.json()).toEqual({ regions: 1 });
    expect(worker.posted).toEqual([]);
});

it('goes to the network without a cached copy, and stores only a 200', async () => {
    worker.active = {};
    await install();

    worker.fetch.mockImplementation(async () => new Response('{"error":"not_synced"}', { status: 503 }));
    const unavailable = await dispatch('/api/shows');
    expect(unavailable!.status).toBe(503);
    expect(unavailable!.headers.get('X-LWTV-Cache')).toBeNull();
    expect(await (await worker.caches.open('lwtv-data')).match('/api/shows')).toBeUndefined();

    worker.fetch.mockImplementation(async () => json({ shows: 3 }, '"s3"'));
    const fresh = await dispatch('/api/shows');
    expect(fresh!.headers.get('X-LWTV-Cache')).toBeNull();
    expect(await (await (await worker.caches.open('lwtv-data')).match('/api/shows'))!.json()).toEqual({ shows: 3 });
});
