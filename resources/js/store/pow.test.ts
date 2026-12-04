import { test, expect, vi, afterEach } from 'vitest';
import vectors from '../../../tests/Fixtures/ratings/vectors.json';
import { solve } from './pow';
import { hasLeadingZeroBits, search } from './pow-search';

const { token, publicKey, difficulty, solves, fails } = vectors.pow;

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

async function hashOf(counter: number | string): Promise<Uint8Array> {
    const input = new TextEncoder().encode(`lwtv-pow:v1:${token}:${publicKey}:${counter}`);
    return new Uint8Array(await crypto.subtle.digest('SHA-256', input));
}

test('the fixture counter solves and the one after it does not', async () => {
    expect(hasLeadingZeroBits(await hashOf(solves), difficulty)).toBe(true);
    expect(hasLeadingZeroBits(await hashOf(fails), difficulty)).toBe(false);
});

test('hasLeadingZeroBits counts whole bytes and the bits after them', () => {
    expect(hasLeadingZeroBits(new Uint8Array([0, 0, 0x3f]), 18)).toBe(true);
    expect(hasLeadingZeroBits(new Uint8Array([0, 0, 0x40]), 18)).toBe(false);
    expect(hasLeadingZeroBits(new Uint8Array([0, 0x01]), 15)).toBe(true);
    expect(hasLeadingZeroBits(new Uint8Array([0, 0x01]), 16)).toBe(false);
    expect(hasLeadingZeroBits(new Uint8Array([0xff]), 0)).toBe(true);
});

test('search returns the smallest solving counter as a decimal string', async () => {
    expect(await search(token, publicKey, difficulty)).toBe(String(solves));
});

test('solves without a worker when Worker is undefined', async () => {
    vi.stubGlobal('Worker', undefined);
    expect(await solve(token, publicKey, difficulty)).toBe(String(solves));
});

test('solves on the main thread when the Worker constructor throws', async () => {
    vi.stubGlobal(
        'Worker',
        class {
            constructor() {
                throw new Error('blocked by policy');
            }
        },
    );
    expect(await solve(token, publicKey, difficulty)).toBe(String(solves));
});

class FakeWorker {
    static last: FakeWorker | null = null;
    onmessage: ((e: MessageEvent) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    posted: unknown[] = [];
    terminated = false;
    constructor(
        public url: URL,
        public options: WorkerOptions,
    ) {
        FakeWorker.last = this;
    }
    postMessage(data: unknown) {
        this.posted.push(data);
    }
    terminate() {
        this.terminated = true;
    }
}

test('uses the module worker and resolves with its answer', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const pending = solve(token, publicKey, difficulty);
    const worker = FakeWorker.last!;
    expect(worker.options).toEqual({ type: 'module' });
    expect(String(worker.url)).toMatch(/pow\.worker\.ts/);
    expect(worker.posted).toEqual([{ token, publicKey, difficulty }]);
    worker.onmessage!(new MessageEvent('message', { data: { counter: '61' } }));
    expect(await pending).toBe('61');
    expect(worker.terminated).toBe(true);
});

test('falls back to the main thread when the worker fails before answering', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const pending = solve(token, publicKey, difficulty);
    const worker = FakeWorker.last!;
    worker.onerror!(new Event('error'));
    expect(await pending).toBe(String(solves));
    expect(worker.terminated).toBe(true);
});

test('falls back to the main thread when the worker reports that it failed', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const pending = solve(token, publicKey, difficulty);
    FakeWorker.last!.onmessage!(new MessageEvent('message', { data: { failed: true } }));
    expect(await pending).toBe(String(solves));
});

test('an aborted signal rejects with an AbortError and stops the worker', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const controller = new AbortController();
    const pending = solve(token, publicKey, difficulty, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.last!.terminated).toBe(true);
});

test('an already aborted signal rejects without starting anything', async () => {
    const ctor = vi.fn();
    vi.stubGlobal('Worker', ctor);
    await expect(solve(token, publicKey, difficulty, AbortSignal.abort())).rejects.toMatchObject({
        name: 'AbortError',
    });
    expect(ctor).not.toHaveBeenCalled();
});

test('the main-thread solver honours an abort part-way through', async () => {
    vi.stubGlobal('Worker', undefined);
    const controller = new AbortController();
    // 40 bits would take far too long: only the abort can end it.
    const pending = solve(token, publicKey, 40, controller.signal);
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});

test('the worker script answers a message with the smallest counter', async () => {
    const posted: unknown[] = [];
    let handler: ((e: MessageEvent) => void) | null = null;
    vi.stubGlobal('self', {
        addEventListener: (_type: string, h: (e: MessageEvent) => void) => {
            handler = h;
        },
        postMessage: (data: unknown) => posted.push(data),
    });
    vi.resetModules();
    await import('./pow.worker');
    handler!(new MessageEvent('message', { data: { token, publicKey, difficulty } }));
    await vi.waitFor(() => expect(posted).toEqual([{ counter: String(solves) }]));
});
