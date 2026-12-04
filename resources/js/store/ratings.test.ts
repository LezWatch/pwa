import { test, expect, vi, beforeEach, afterEach } from 'vitest';
import { deleteServerRatings, enroll, sendRating, withdrawRating, RatingsApiError, __resetRatingsForTests } from './ratings';
import { noteServerDate, serverNow } from './clock';
import { solve } from './pow';
import { fromBase64Url, toBase64Url } from './base64url';
import type { Identity } from './identity';

vi.mock('./pow', () => ({ solve: vi.fn(async () => '7') }));

type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | Error | 'hang';
type Call = { url: string; init: RequestInit };

const NOW = 1_796_342_400_200; // 200 ms into a second
const TOKEN = 'v1.1796343000.8.AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

let identity: Identity;

beforeEach(async () => {
    __resetRatingsForTests();
    vi.mocked(solve).mockReset().mockImplementation(async () => '7');
    const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    identity = {
        alg: 'Ed25519',
        privateKey: pair.privateKey,
        publicKey: pair.publicKey,
        publicKeyRaw: toBase64Url(await crypto.subtle.exportKey('raw', pair.publicKey)),
        createdAt: 0,
    };
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

/** Answers each request with the next reply, in order, and records what was sent. */
function stubServer(replies: Reply[]): Call[] {
    const calls: Call[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            calls.push({ url, init });
            const reply = replies.shift();
            if (reply === undefined) throw new Error(`Unexpected request to ${url}`);
            if (reply instanceof Error) throw reply;
            if (reply === 'hang') {
                return new Promise<Response>((_, reject) => {
                    init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
                });
            }
            const body = reply.body === undefined ? null : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body);
            return new Response(body, { status: reply.status, headers: { 'Content-Type': 'application/json', ...reply.headers } });
        }),
    );
    return calls;
}

const saved = { status: 200, body: { saved: true } };
const challenge = { status: 200, body: { token: TOKEN, difficulty: 8 } };
const error = (status: number, code: string, headers?: Record<string, string>) => ({ status, body: { error: code }, headers });
const bodyOf = (call: Call) => JSON.parse(call.init.body as string);
const httpDate = (ms: number) => new Date(ms).toUTCString();

/** Real timers for flushing Web Crypto and promise work; only setTimeout and Date are faked. */
function fakeClock(now = NOW) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now });
}
// Node's setImmediate, which fakeClock leaves real. Not in the DOM types this project uses.
const { setImmediate } = globalThis as unknown as { setImmediate: (cb: () => void) => void };
const flush = async () => {
    for (let i = 0; i < 10; i++) await new Promise<void>((r) => setImmediate(r));
};
/**
 * Waits, on real time, until `done()` is true. Web Crypto signs on Node's thread pool, so a fixed
 * number of turns is not enough on a slow machine (CI). Fails after 5 s rather than hanging.
 */
const until = async (done: () => boolean, ms = 5_000) => {
    const deadline = performance.now() + ms;
    while (!done()) {
        if (performance.now() > deadline) throw new Error('until(): condition not met in time');
        await new Promise<void>((r) => setImmediate(r));
    }
};

async function verifies(message: string, signature: string): Promise<boolean> {
    return crypto.subtle.verify('Ed25519', identity.publicKey, fromBase64Url(signature), new TextEncoder().encode(message));
}

async function rejection(promise: Promise<unknown>): Promise<RatingsApiError> {
    const e = await promise.then(
        () => {
            throw new Error('Expected a rejection.');
        },
        (err: unknown) => err,
    );
    expect(e).toBeInstanceOf(RatingsApiError);
    return e as RatingsApiError;
}

test('sendRating signs the rating string at serverNow and sends exactly the five spec fields', async () => {
    fakeClock();
    const calls = stubServer([saved]);

    expect(await sendRating(identity, 90001, 4)).toBe('saved');

    expect(calls).toHaveLength(1);
    const [{ url, init }] = calls;
    expect(url).toBe('/api/ratings');
    expect(init.method).toBe('POST');
    expect(init.cache).toBe('no-store');
    expect(init.credentials).toBeUndefined();
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    const body = bodyOf(calls[0]);
    expect(Object.keys(body).sort()).toEqual(['publicKey', 'showId', 'signature', 'stars', 'timestamp']);
    expect(body).toMatchObject({ showId: 90001, stars: 4, timestamp: Math.floor(NOW / 1000), publicKey: identity.publicKeyRaw });
    expect(await verifies(`lwtv-rating:v1:90001:4:${Math.floor(NOW / 1000)}`, body.signature)).toBe(true);
});

test('on 401 unknown_key it fetches a challenge, enrolls, then resends once', async () => {
    const calls = stubServer([error(401, 'unknown_key'), challenge, { status: 201, body: { enrolled: true } }, saved]);

    expect(await sendRating(identity, 7, 5)).toBe('saved');

    expect(calls.map((c) => [c.init.method ?? 'GET', c.url])).toEqual([
        ['POST', '/api/ratings'],
        ['GET', '/api/enroll/challenge'],
        ['POST', '/api/enroll'],
        ['POST', '/api/ratings'],
    ]);
    expect(calls[1].init.cache).toBe('no-store');
    expect(vi.mocked(solve)).toHaveBeenCalledWith(TOKEN, identity.publicKeyRaw, 8, expect.any(AbortSignal));

    const enrollBody = bodyOf(calls[2]);
    expect(Object.keys(enrollBody).sort()).toEqual(['counter', 'publicKey', 'signature', 'token']);
    expect(enrollBody).toMatchObject({ publicKey: identity.publicKeyRaw, token: TOKEN, counter: '7' });
    expect(new Headers(calls[2].init.headers).get('Content-Type')).toBe('application/json');
    expect(await verifies(`lwtv-enroll:v1:${TOKEN}:${identity.publicKeyRaw}`, enrollBody.signature)).toBe(true);

    const resent = bodyOf(calls[3]);
    expect(await verifies(`lwtv-rating:v1:7:5:${resent.timestamp}`, resent.signature)).toBe(true);
});

test('a second unknown_key after enrolling rejects', async () => {
    stubServer([error(401, 'unknown_key'), challenge, { status: 200, body: { enrolled: true } }, error(401, 'unknown_key')]);
    const e = await rejection(sendRating(identity, 7, 5));
    expect(e).toMatchObject({ code: 'unknown_key', status: 401, retryable: false });
});

test('two votes that both need enrolling share one enrollment', async () => {
    let enrolled = false;
    const urls: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            urls.push(url);
            const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
            if (url === '/api/enroll/challenge') return json(200, challenge.body);
            if (url === '/api/enroll') {
                enrolled = true;
                return json(201, { enrolled: true });
            }
            return enrolled ? json(200, { saved: true }) : json(401, { error: 'unknown_key' });
        }),
    );
    await expect(Promise.all([sendRating(identity, 1, 3), sendRating(identity, 2, 4)])).resolves.toEqual(['saved', 'saved']);
    expect(urls.filter((u) => u === '/api/enroll/challenge')).toHaveLength(1);
    expect(vi.mocked(solve)).toHaveBeenCalledTimes(1);
});

test('on 409 clock_skew with a Date an hour ahead it signs again once with the corrected time', async () => {
    fakeClock();
    const calls = stubServer([error(409, 'clock_skew', { Date: httpDate(NOW + 3_600_000) }), saved]);

    expect(await sendRating(identity, 3, 2)).toBe('saved');

    const [first, second] = calls.map(bodyOf);
    expect(first.timestamp).toBe(Math.floor(NOW / 1000));
    expect(second.timestamp).toBe(Math.floor(NOW / 1000) + 3600);
    expect(await verifies(`lwtv-rating:v1:3:2:${second.timestamp}`, second.signature)).toBe(true);
});

test('a clock corrected backwards resends at once: the rejected timestamp does not count as sent', async () => {
    fakeClock();
    const calls = stubServer([error(409, 'clock_skew', { Date: httpDate(NOW - 3_600_000) }), saved]);
    let result: string | undefined;
    void sendRating(identity, 3, 2).then((r) => (result = r));
    await until(() => result !== undefined);
    expect(result).toBe('saved');
    expect(bodyOf(calls[1]).timestamp).toBe(Math.floor(NOW / 1000) - 3600);
});

test('a second clock_skew rejects', async () => {
    fakeClock();
    stubServer([
        error(409, 'clock_skew', { Date: httpDate(NOW + 3_600_000) }),
        error(409, 'clock_skew', { Date: httpDate(NOW + 7_200_000) }),
    ]);
    const e = await rejection(sendRating(identity, 3, 2));
    expect(e).toMatchObject({ code: 'clock_skew', status: 409, retryable: false });
});

test('clock offset ignores a missing Date header', async () => {
    fakeClock();
    const at = (date?: string) => new Response(null, { headers: date === undefined ? {} : { Date: date } });

    noteServerDate(at(httpDate(NOW + 3_600_000)));
    expect(serverNow()).toBe(Math.floor(NOW / 1000) + 3600);

    noteServerDate(at());
    expect(serverNow()).toBe(Math.floor(NOW / 1000) + 3600);
    noteServerDate(at('not a date'));
    expect(serverNow()).toBe(Math.floor(NOW / 1000) + 3600);

    // Error responses count too.
    stubServer([error(422, 'invalid_request', { Date: httpDate(NOW - 60_000) })]);
    await rejection(sendRating(identity, 1, 1));
    expect(serverNow()).toBe(Math.floor(NOW / 1000) - 60);
});

test('a second vote for one show in the same second waits for the next second', async () => {
    fakeClock();
    const calls = stubServer([saved, saved]);

    const first = sendRating(identity, 5, 3);
    const second = sendRating(identity, 5, 4);
    expect(await first).toBe('saved');
    await flush();
    expect(calls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(799);
    await flush();
    expect(calls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(await second).toBe('saved');
    const [a, b] = calls.map(bodyOf);
    expect(b.timestamp).toBeGreaterThan(a.timestamp);
    expect(b.stars).toBe(4);
});

test('votes for different shows do not wait for each other', async () => {
    fakeClock();
    const calls = stubServer([saved, saved]);
    await expect(Promise.all([sendRating(identity, 5, 3), sendRating(identity, 6, 3)])).resolves.toEqual(['saved', 'saved']);
    expect(calls.map(bodyOf).map((b) => b.timestamp)).toEqual([Math.floor(NOW / 1000), Math.floor(NOW / 1000)]);
});

test('a far-future timestamp kept after a failure is dropped once the clock is corrected', async () => {
    fakeClock();
    // The first vote fails with a 503 whose Date says this device was an hour ahead.
    const calls = stubServer([{ status: 503, headers: { Date: httpDate(NOW - 3_600_000) } }, saved]);
    await rejection(sendRating(identity, 3, 2));

    let result: string | undefined;
    void sendRating(identity, 3, 3).then((r) => (result = r));
    await until(() => result !== undefined);
    expect(result).toBe('saved');
    expect(bodyOf(calls[1]).timestamp).toBe(Math.floor(NOW / 1000) - 3600);
});

test('a failed vote does not block the next one for the same show', async () => {
    const calls = stubServer([error(422, 'invalid_request'), saved]);
    const first = sendRating(identity, 5, 3);
    const second = sendRating(identity, 5, 4);
    await rejection(first);
    expect(await second).toBe('saved');
    expect(calls).toHaveLength(2);
});

test('a network error is retryable, with no code or status', async () => {
    stubServer([new TypeError('Failed to fetch')]);
    const e = await rejection(sendRating(identity, 1, 1));
    expect(e).toMatchObject({ code: null, status: null, retryable: true });
});

test('a vote times out after 10 seconds, retryable', async () => {
    fakeClock();
    const calls = stubServer(['hang']);
    const pending = rejection(sendRating(identity, 1, 1));
    await until(() => calls.length === 1);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(calls[0].init.signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const e = await pending;
    expect(calls[0].init.signal!.aborted).toBe(true);
    expect(e).toMatchObject({ code: null, status: null, retryable: true });
});

test('429 is retryable and carries Retry-After', async () => {
    stubServer([error(429, 'too_many_requests', { 'Retry-After': '30' })]);
    const e = await rejection(sendRating(identity, 1, 1));
    expect(e).toMatchObject({ code: 'too_many_requests', status: 429, retryable: true, retryAfter: 30 });
});

test('503 is retryable', async () => {
    stubServer([{ status: 503, body: '<html>Bad gateway</html>' }]);
    const e = await rejection(sendRating(identity, 1, 1));
    expect(e).toMatchObject({ code: null, status: 503, retryable: true });
});

test('422 and 401 invalid_signature are not retryable, and invalid_signature does not enroll', async () => {
    stubServer([error(422, 'unknown_show')]);
    expect(await rejection(sendRating(identity, 1, 1))).toMatchObject({ code: 'unknown_show', status: 422, retryable: false });

    const calls = stubServer([error(401, 'invalid_signature')]);
    expect(await rejection(sendRating(identity, 1, 1))).toMatchObject({
        code: 'invalid_signature',
        status: 401,
        retryable: false,
    });
    expect(calls.map((c) => c.url)).toEqual(['/api/ratings']);
});

test('a 200 duplicate resolves saved', async () => {
    stubServer([{ status: 200, body: { saved: true, duplicate: true } }]);
    expect(await sendRating(identity, 1, 1)).toBe('saved');
});

test('409 stale_timestamp rejects, not retryable', async () => {
    stubServer([error(409, 'stale_timestamp')]);
    const e = await rejection(sendRating(identity, 1, 1));
    expect(e).toMatchObject({ code: 'stale_timestamp', status: 409, retryable: false });
});

test('enroll accepts 200 for a key that was already enrolled', async () => {
    const calls = stubServer([challenge, { status: 200, body: { enrolled: true } }]);
    await expect(enroll(identity)).resolves.toBeUndefined();
    expect(calls).toHaveLength(2);
});

test('enroll solves a fresh challenge once after bad_challenge, then gives up', async () => {
    const calls = stubServer([challenge, error(400, 'bad_challenge'), challenge, { status: 201, body: { enrolled: true } }]);
    await enroll(identity);
    expect(calls.map((c) => c.url)).toEqual(['/api/enroll/challenge', '/api/enroll', '/api/enroll/challenge', '/api/enroll']);

    stubServer([challenge, error(400, 'bad_challenge'), challenge, error(400, 'bad_challenge')]);
    expect(await rejection(enroll(identity))).toMatchObject({ code: 'bad_challenge', status: 400, retryable: false });
});

test("the enroll POST's 10-second timer starts after the puzzle is solved", async () => {
    fakeClock();
    let solving = false;
    vi.mocked(solve).mockImplementation(() => {
        solving = true;
        return new Promise((resolve) => setTimeout(() => resolve('7'), 15_000));
    });
    const calls = stubServer([challenge, { status: 201, body: { enrolled: true } }]);

    const pending = enroll(identity);
    await until(() => solving);
    await vi.advanceTimersByTimeAsync(15_000);
    await until(() => calls.length === 2);
    expect(calls).toHaveLength(2);
    await expect(pending).resolves.toBeUndefined();
});

test('enroll rejects a challenge response of the wrong shape', async () => {
    stubServer([{ status: 200, body: { token: 5 } }]);
    expect(await rejection(enroll(identity))).toMatchObject({ code: null, status: 200, retryable: false });
});

// --- deleteServerRatings ---

const deleted = { status: 200, body: { deleted: true } };
const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
/** A promise and the function that settles it. */
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
}

test('deleteServerRatings signs the delete string at serverNow and sends exactly the three spec fields as a DELETE', async () => {
    fakeClock();
    const calls = stubServer([deleted]);

    await expect(deleteServerRatings(identity)).resolves.toBeUndefined();

    expect(calls).toHaveLength(1);
    const [{ url, init }] = calls;
    expect(url).toBe('/api/ratings');
    expect(init.method).toBe('DELETE');
    expect(init.cache).toBe('no-store');
    expect(init.credentials).toBeUndefined();
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    const body = bodyOf(calls[0]);
    expect(Object.keys(body).sort()).toEqual(['publicKey', 'signature', 'timestamp']);
    expect(body).toMatchObject({ publicKey: identity.publicKeyRaw, timestamp: Math.floor(NOW / 1000) });
    expect(await verifies(`lwtv-delete:v1:${identity.publicKeyRaw}:${Math.floor(NOW / 1000)}`, body.signature)).toBe(true);
});

test('deleteServerRatings on clock_skew signs once more with the corrected time, then gives up', async () => {
    fakeClock();
    const calls = stubServer([error(409, 'clock_skew', { Date: httpDate(NOW + 3_600_000) }), deleted]);
    await deleteServerRatings(identity);
    const [first, second] = calls.map(bodyOf);
    expect(first.timestamp).toBe(Math.floor(NOW / 1000));
    expect(second.timestamp).toBe(Math.floor(NOW / 1000) + 3600);
    expect(await verifies(`lwtv-delete:v1:${identity.publicKeyRaw}:${second.timestamp}`, second.signature)).toBe(true);

    stubServer([
        error(409, 'clock_skew', { Date: httpDate(NOW + 7_200_000) }),
        error(409, 'clock_skew', { Date: httpDate(NOW + 9_000_000) }),
    ]);
    __resetRatingsForTests();
    expect(await rejection(deleteServerRatings(identity))).toMatchObject({ code: 'clock_skew', status: 409, retryable: false });
});

test('deleteServerRatings times out after 5 seconds, retryable with no code', async () => {
    fakeClock();
    const calls = stubServer(['hang']);
    const pending = rejection(deleteServerRatings(identity));
    await until(() => calls.length === 1);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(calls[0].init.signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const e = await pending;
    expect(calls[0].init.signal!.aborted).toBe(true);
    expect(e).toMatchObject({ code: null, status: null, retryable: true });
});

test('deleteServerRatings rejects on 401, 422, 429 and a 200 of the wrong shape', async () => {
    stubServer([error(401, 'invalid_signature')]);
    expect(await rejection(deleteServerRatings(identity))).toMatchObject({ code: 'invalid_signature', status: 401, retryable: false });
    stubServer([error(422, 'invalid_request')]);
    expect(await rejection(deleteServerRatings(identity))).toMatchObject({ code: 'invalid_request', status: 422, retryable: false });
    stubServer([error(429, 'too_many_requests', { 'Retry-After': '12' })]);
    expect(await rejection(deleteServerRatings(identity))).toMatchObject({ code: 'too_many_requests', retryable: true, retryAfter: 12 });
    stubServer([{ status: 200, body: { saved: true } }]);
    expect(await rejection(deleteServerRatings(identity))).toMatchObject({ code: null, status: 200, retryable: false });
});

test('a vote in flight finishes before the DELETE is signed and sent', async () => {
    const vote = deferred<Response>();
    const sent: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            sent.push(`${init.method} ${url}`);
            return init.method === 'POST' ? vote.promise : json(200, { deleted: true });
        }),
    );

    const pending = sendRating(identity, 5, 3);
    await until(() => sent.length === 1);
    let done = false;
    const del = deleteServerRatings(identity).then(() => (done = true));
    await flush();
    expect(sent).toEqual(['POST /api/ratings']);
    expect(done).toBe(false);

    vote.resolve(json(200, { saved: true }));
    expect(await pending).toBe('saved');
    await del;
    expect(sent).toEqual(['POST /api/ratings', 'DELETE /api/ratings']);
});

test('a vote in flight that meets unknown_key during a delete does not enroll again', async () => {
    const vote = deferred<Response>();
    const sent: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            sent.push(`${init.method} ${url}`);
            return init.method === 'POST' ? vote.promise : json(200, { deleted: true });
        }),
    );

    const pending = rejection(sendRating(identity, 5, 3));
    await until(() => sent.length === 1);
    const del = deleteServerRatings(identity);
    await flush();
    vote.resolve(json(401, { error: 'unknown_key' }));

    expect(await pending).toMatchObject({ code: 'deleting', status: null, retryable: false });
    await del;
    expect(sent).toEqual(['POST /api/ratings', 'DELETE /api/ratings']);
    expect(vi.mocked(solve)).not.toHaveBeenCalled();
});

test('an enroll in flight is aborted, and no enroll POST is sent', async () => {
    let signal: AbortSignal | undefined;
    vi.mocked(solve).mockImplementation((_token, _key, _difficulty, s) => {
        signal = s;
        return new Promise((_, reject) =>
            s?.addEventListener('abort', () => reject(new DOMException('The puzzle was cancelled.', 'AbortError'))),
        );
    });
    const calls = stubServer([challenge, deleted]);

    const enrolling = rejection(enroll(identity));
    await until(() => signal !== undefined);
    await deleteServerRatings(identity);

    expect(signal!.aborted).toBe(true);
    expect(await enrolling).toMatchObject({ code: 'deleting', status: null, retryable: false });
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
        ['GET', '/api/enroll/challenge'],
        ['DELETE', '/api/ratings'],
    ]);
});

test('sendRating and enroll reject with deleting while a delete is under way, and after it succeeds', async () => {
    const answer = deferred<Response>();
    const sent: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            sent.push(`${init.method} ${url}`);
            return answer.promise;
        }),
    );

    const del = deleteServerRatings(identity);
    await until(() => sent.length === 1);
    expect(await rejection(sendRating(identity, 5, 3))).toMatchObject({ code: 'deleting', status: null, retryable: false });
    expect(await rejection(enroll(identity))).toMatchObject({ code: 'deleting', status: null, retryable: false });

    answer.resolve(json(200, { deleted: true }));
    await del;
    // The device is about to wipe: nothing may write the key back.
    expect(await rejection(sendRating(identity, 5, 3))).toMatchObject({ code: 'deleting' });
    expect(sent).toEqual(['DELETE /api/ratings']);
});

test('after a failed delete, sendRating works again', async () => {
    stubServer([new TypeError('Failed to fetch')]);
    expect(await rejection(deleteServerRatings(identity))).toMatchObject({ code: null, status: null, retryable: true });

    const calls = stubServer([saved]);
    expect(await sendRating(identity, 5, 3)).toBe('saved');
    expect(calls).toHaveLength(1);
});

test('a vote waiting for a later timestamp when a delete starts rejects with deleting, and the DELETE goes out at once', async () => {
    fakeClock();
    // The first vote's Date says this device is 300 s ahead, so the next vote for the show must
    // wait about 300 s for a later timestamp. No timer is advanced: the delete must wake it.
    const calls = stubServer([{ status: 200, body: { saved: true }, headers: { Date: httpDate(NOW - 300_000) } }, deleted]);
    expect(await sendRating(identity, 5, 3)).toBe('saved');
    const waiting = rejection(sendRating(identity, 5, 4));
    await flush();
    expect(calls).toHaveLength(1);

    await deleteServerRatings(identity);

    expect(await waiting).toMatchObject({ code: 'deleting', status: null, retryable: false });
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
        ['POST', '/api/ratings'],
        ['DELETE', '/api/ratings'],
    ]);
});

test('a vote still signing when a delete starts rejects with deleting and sends no POST', async () => {
    const realSign = crypto.subtle.sign.bind(crypto.subtle);
    const signing = deferred<void>();
    let started = false;
    const spy = vi.spyOn(crypto.subtle, 'sign').mockImplementation(async (...args: Parameters<SubtleCrypto['sign']>) => {
        const message = new TextDecoder().decode(args[2] as Uint8Array);
        if (message.startsWith('lwtv-rating:')) {
            started = true;
            await signing.promise;
        }
        return realSign(...args);
    });
    const calls = stubServer([deleted]);

    try {
        const vote = rejection(sendRating(identity, 5, 3));
        await until(() => started);
        const del = deleteServerRatings(identity);
        await flush();
        signing.resolve();

        expect(await vote).toMatchObject({ code: 'deleting', status: null, retryable: false });
        await del;
        expect(calls.map((c) => [c.init.method, c.url])).toEqual([['DELETE', '/api/ratings']]);
    } finally {
        spy.mockRestore();
    }
});

test('a vote queued behind another for the same show, not yet started, rejects with deleting and sends no POST', async () => {
    const first = deferred<Response>();
    const sent: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            sent.push(`${init.method} ${url}`);
            return init.method === 'POST' ? first.promise : json(200, { deleted: true });
        }),
    );

    const a = sendRating(identity, 5, 3);
    const b = rejection(sendRating(identity, 5, 4));
    await until(() => sent.length === 1);
    const del = deleteServerRatings(identity);
    await flush();
    first.resolve(json(200, { saved: true }));

    expect(await a).toBe('saved');
    expect(await b).toMatchObject({ code: 'deleting', status: null, retryable: false });
    await del;
    expect(sent).toEqual(['POST /api/ratings', 'DELETE /api/ratings']);
});

test('an enroll POST already on the wire is awaited, not aborted, and the DELETE goes after it', async () => {
    const enrollAnswer = deferred<Response>();
    const sent: string[] = [];
    let aborted = false;
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            sent.push(`${init.method} ${url}`);
            init.signal?.addEventListener('abort', () => (aborted = true));
            if (url === '/api/enroll/challenge') return json(200, challenge.body);
            if (url === '/api/enroll') return enrollAnswer.promise;
            return json(200, { deleted: true });
        }),
    );

    let enrolled = false;
    const enrolling = enroll(identity).then(() => (enrolled = true));
    await until(() => sent.length === 2);
    let done = false;
    const del = deleteServerRatings(identity).then(() => (done = true));
    await flush();
    expect(sent).toEqual(['GET /api/enroll/challenge', 'POST /api/enroll']);
    expect(done).toBe(false);

    enrollAnswer.resolve(json(201, { enrolled: true }));
    await enrolling;
    expect(enrolled).toBe(true);
    await del;
    expect(aborted).toBe(false);
    expect(sent).toEqual(['GET /api/enroll/challenge', 'POST /api/enroll', 'DELETE /api/ratings']);
});

test('a failed delete after a successful one keeps votes and enrollment refused', async () => {
    stubServer([deleted]);
    await deleteServerRatings(identity);

    stubServer([new TypeError('Failed to fetch')]);
    expect(await rejection(deleteServerRatings(identity))).toMatchObject({ code: null, status: null, retryable: true });

    const calls = stubServer([]);
    expect(await rejection(sendRating(identity, 5, 3))).toMatchObject({ code: 'deleting' });
    expect(await rejection(enroll(identity))).toMatchObject({ code: 'deleting' });
    expect(calls).toHaveLength(0);
});

test('two concurrent deletes for one key share one DELETE', async () => {
    const answer = deferred<Response>();
    const sent: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            sent.push(`${init.method} ${url}`);
            return answer.promise;
        }),
    );

    const a = deleteServerRatings(identity);
    const b = deleteServerRatings(identity);
    expect(b).toBe(a);
    await until(() => sent.length === 1);
    await flush();
    answer.resolve(json(200, { deleted: true }));
    await Promise.all([a, b]);
    expect(sent).toEqual(['DELETE /api/ratings']);
});

test('withdrawRating signs the withdraw string and sends four fields', async () => {
    fakeClock();
    const calls = stubServer([{ status: 200, body: { withdrawn: true } }]);

    expect(await withdrawRating(identity, 90001)).toBe('withdrawn');

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/ratings/withdraw');
    expect(calls[0].init.method).toBe('POST');
    const body = bodyOf(calls[0]);
    expect(Object.keys(body).sort()).toEqual(['publicKey', 'showId', 'signature', 'timestamp']);
    expect(await verifies(`lwtv-withdraw:v1:90001:${Math.floor(NOW / 1000)}`, body.signature)).toBe(true);
});

test('withdrawRating on unknown_key resolves without enrolling', async () => {
    const calls = stubServer([error(401, 'unknown_key')]);
    const onCheck = vi.fn();

    expect(await withdrawRating(identity, 7)).toBe('withdrawn');
    expect(calls).toHaveLength(1);
    expect(onCheck).not.toHaveBeenCalled();
});

test('withdrawRating rejects a bad show id without sending', async () => {
    const calls = stubServer([]);
    await expect(withdrawRating(identity, 0)).rejects.toBeInstanceOf(RangeError);
    expect(calls).toHaveLength(0);
});

test('a withdrawal queued after a vote for the same show is signed later', async () => {
    fakeClock();
    const calls = stubServer([saved, { status: 200, body: { withdrawn: true } }]);

    const vote = sendRating(identity, 5, 3);
    const withdraw = withdrawRating(identity, 5);
    // The withdrawal waits for the next second, so it is strictly later than the vote.
    await until(() => calls.length === 1);
    await vi.advanceTimersByTimeAsync(1_000);
    await Promise.all([vote, withdraw]);

    expect(calls.map((c) => c.url)).toEqual(['/api/ratings', '/api/ratings/withdraw']);
    expect(bodyOf(calls[1]).timestamp).toBeGreaterThan(bodyOf(calls[0]).timestamp);
});

test('sendRating calls onCheck once, as the enrollment starts', async () => {
    const onCheck = vi.fn();
    stubServer([error(401, 'unknown_key'), challenge, { status: 201, body: { enrolled: true } }, saved]);

    expect(await sendRating(identity, 3, 5, { onCheck })).toBe('saved');
    expect(onCheck).toHaveBeenCalledTimes(1);
});

test('sendRating does not call onCheck for an enrolled key', async () => {
    const onCheck = vi.fn();
    stubServer([saved]);

    await sendRating(identity, 3, 5, { onCheck });
    expect(onCheck).not.toHaveBeenCalled();
});

test('an aborted signal stops a vote after enrolling, before it is sent', async () => {
    const controller = new AbortController();
    const calls = stubServer([error(401, 'unknown_key'), challenge, { status: 201, body: { enrolled: true } }]);

    const vote = sendRating(identity, 3, 5, { onCheck: () => controller.abort(), signal: controller.signal });
    const e = await rejection(vote);

    expect(e).toMatchObject({ code: 'cancelled', status: null, retryable: false });
    expect(calls.map((c) => c.url)).toEqual(['/api/ratings', '/api/enroll/challenge', '/api/enroll']);
});

// Other tabs. Tab B is a second module instance, with its own state and channel, sharing
// this file's fetch stub and identity.

type Tab = typeof import('./ratings');
const tabs: Tab[] = [];

afterEach(() => {
    for (const tab of tabs.splice(0)) tab.__resetRatingsForTests();
});

/** Opens tab B, and waits until tab A has answered the question it asks on opening. */
async function openTab(): Promise<Tab> {
    vi.resetModules();
    const tab = await import('./ratings');
    tabs.push(tab);
    await settleChannel();
    return tab;
}

/** Gives the store channel time to deliver to every tab. */
const settleChannel = () => new Promise<void>((r) => setTimeout(r, 50));

/** Resolves once a ratings-delete message with this state has been posted, then lets it land. */
function heard(state: 'started' | 'failed' | 'done'): Promise<void> {
    const observer = new BroadcastChannel('lwtv-store');
    return new Promise<void>((resolve) => {
        observer.onmessage = (event: MessageEvent) => {
            if (event.data?.type === 'ratings-delete' && event.data.state === state) {
                observer.close();
                resolve();
            }
        };
    }).then(settleChannel);
}

/** A stub that answers DELETE when told to, saves votes at once, and records each request. */
function stubDeleteServer() {
    const answer = deferred<Response>();
    const sent: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            sent.push(`${init.method} ${url}`);
            if (init.method === 'DELETE') return answer.promise;
            if (url === '/api/enroll/challenge') return json(200, { token: TOKEN, difficulty: 8 });
            return json(200, url === '/api/enroll' ? { enrolled: true } : { saved: true });
        }),
    );
    return { answer, sent };
}

const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (e: { code?: string }) => e.code);

test('another tab refuses votes and enrollment during a delete, sends nothing, and votes again after it fails', async () => {
    const b = await openTab();
    const { answer, sent } = stubDeleteServer();

    const started = heard('started');
    const del = deleteServerRatings(identity);
    await started;
    expect(await codeOf(b.sendRating(identity, 5, 3))).toBe('deleting');
    expect(await codeOf(b.withdrawRating(identity, 5))).toBe('deleting');
    expect(await codeOf(b.enroll(identity))).toBe('deleting');
    expect(sent).toEqual(['DELETE /api/ratings']);

    const failed = heard('failed');
    answer.resolve(json(503, { error: 'unavailable' }));
    expect(await rejection(del)).toMatchObject({ status: 503 });
    await failed;
    expect(await b.sendRating(identity, 5, 3)).toBe('saved');
    expect(sent).toEqual(['DELETE /api/ratings', 'POST /api/ratings']);
});

test('after a delete succeeds, another tab stays refused', async () => {
    const b = await openTab();
    const { answer, sent } = stubDeleteServer();

    const done = heard('done');
    const del = deleteServerRatings(identity);
    answer.resolve(json(200, { deleted: true }));
    await del;
    await done;
    expect(await codeOf(b.sendRating(identity, 5, 3))).toBe('deleting');
    expect(await codeOf(b.enroll(identity))).toBe('deleting');
    expect(sent).toEqual(['DELETE /api/ratings']);
});

test("another tab's enrollment still solving when a delete starts is aborted before its POST", async () => {
    const b = await openTab();
    const { answer, sent } = stubDeleteServer();
    const solving = deferred<string>();
    vi.mocked(solve).mockImplementation(() => solving.promise);

    const enrolling = codeOf(b.enroll(identity));
    await until(() => sent.length === 1);

    const started = heard('started');
    const del = deleteServerRatings(identity);
    await started;
    solving.resolve('7');
    expect(await enrolling).toBe('deleting');

    answer.resolve(json(200, { deleted: true }));
    await del;
    expect(sent).toEqual(['GET /api/enroll/challenge', 'DELETE /api/ratings']);
});

test('a tab opened during a delete asks, and refuses votes', async () => {
    const { answer, sent } = stubDeleteServer();
    const del = deleteServerRatings(identity);
    await until(() => sent.length === 1);

    const b = await openTab();
    expect(await codeOf(b.sendRating(identity, 5, 3))).toBe('deleting');
    expect(sent).toEqual(['DELETE /api/ratings']);

    answer.resolve(json(200, { deleted: true }));
    await del;
});
