// The enroll puzzle: the smallest counter whose
// SHA-256("lwtv-pow:v1:{token}:{publicKey}:{counter}") starts with `difficulty` zero bits.
// Shared by the worker and the main-thread fallback, so both find the same answer.

/** Stops at the largest exact integer, which is 16 digits and inside the server's `^(0|[1-9][0-9]{0,15})$`. */
const MAX_COUNTER = Number.MAX_SAFE_INTEGER;
// On the main thread, give the page a turn this often so the screen keeps drawing.
const YIELD_EVERY = 500;

export function abortError(): DOMException {
    return new DOMException('The puzzle was cancelled.', 'AbortError');
}

export function hasLeadingZeroBits(hash: Uint8Array, bits: number): boolean {
    const whole = Math.floor(bits / 8);
    for (let i = 0; i < whole; i++) if (hash[i] !== 0) return false;
    const rest = bits % 8;
    return rest === 0 || hash[whole] >> (8 - rest) === 0;
}

export interface SearchOptions {
    signal?: AbortSignal;
    /** Await a macrotask every so many hashes. Off in the worker, which has no screen to keep. */
    yieldToPage?: boolean;
}

export async function search(
    token: string,
    publicKey: string,
    difficulty: number,
    { signal, yieldToPage = false }: SearchOptions = {},
): Promise<string> {
    const encoder = new TextEncoder();
    const prefix = `lwtv-pow:v1:${token}:${publicKey}:`;
    for (let counter = 0; counter <= MAX_COUNTER; counter++) {
        if (counter % YIELD_EVERY === 0) {
            if (yieldToPage) await new Promise((resolve) => setTimeout(resolve, 0));
            if (signal?.aborted) throw abortError();
        }
        const hash = await crypto.subtle.digest('SHA-256', encoder.encode(prefix + counter));
        if (hasLeadingZeroBits(new Uint8Array(hash), difficulty)) return String(counter);
    }
    throw new Error('No counter solves this puzzle.');
}
