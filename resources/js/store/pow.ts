import { abortError, search } from './pow-search';

/**
 * Solves the enroll puzzle and returns the smallest counter, as a decimal string.
 * Runs in a module worker when it can. If there's no Worker, the constructor
 * throws, or the worker fails before answering, it solves on the main thread,
 * yielding now and then so the screen stays responsive. An abort rejects with
 * an AbortError and stops the worker.
 */
export function solve(token: string, publicKey: string, difficulty: number, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) return Promise.reject(abortError());

    const onMainThread = () => search(token, publicKey, difficulty, { signal, yieldToPage: true });

    if (typeof Worker === 'undefined') return onMainThread();
    let worker: Worker;
    try {
        // A literal URL, so Vite emits the worker under /build (worker-src 'self').
        worker = new Worker(new URL('./pow.worker.ts', import.meta.url), { type: 'module' });
    } catch {
        return onMainThread();
    }

    return new Promise<string>((resolve, reject) => {
        let done = false;
        const finish = () => {
            done = true;
            worker.terminate();
            signal?.removeEventListener('abort', onAbort);
        };
        const onAbort = () => {
            if (done) return;
            finish();
            reject(abortError());
        };
        signal?.addEventListener('abort', onAbort);

        worker.onmessage = (event: MessageEvent<{ counter?: unknown }>) => {
            if (done) return;
            finish();
            const counter = event.data?.counter;
            if (typeof counter === 'string') resolve(counter);
            else onMainThread().then(resolve, reject);
        };
        worker.onerror = (event: Event) => {
            if (done) return;
            event.preventDefault?.();
            finish();
            onMainThread().then(resolve, reject);
        };
        worker.postMessage({ token, publicKey, difficulty });
    });
}

/**
 * Dev only: times one solve at a fresh random token, as the real puzzle would see it.
 * In the dev build's console: `await (await import('/resources/js/store/pow.ts')).__timeSolveForDev()`.
 */
export async function __timeSolveForDev(difficulty = 18, runs = 5): Promise<{ ms: number[]; median: number }> {
    const ms: number[] = [];
    for (let i = 0; i < runs; i++) {
        const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
        const started = performance.now();
        await solve(`dev.${nonce}`, 'A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg', difficulty);
        ms.push(Math.round(performance.now() - started));
    }
    const sorted = [...ms].sort((a, b) => a - b);
    return { ms, median: sorted[Math.floor(sorted.length / 2)] };
}
