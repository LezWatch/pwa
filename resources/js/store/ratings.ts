// The ratings service client: enroll this device's key, send signed votes, and delete them.
// With app/data.ts and store/usage.ts, one of the three modules that call fetch, and only for these routes.
// See docs/superpowers/specs/2026-12-04-ratings-service-design.md.
import { toBase64Url } from './base64url';
import { msUntilAfter, noteServerDate, serverNow, __resetClockForTests } from './clock';
import { channel, type StoreMessage } from './db';
import type { Identity } from './identity';
import { solve } from './pow';

type Route = '/api/enroll/challenge' | '/api/enroll' | '/api/ratings' | '/api/ratings/withdraw';
type Stars = 1 | 2 | 3 | 4 | 5;

type Method = 'GET' | 'POST' | 'DELETE';

const TIMEOUT_MS = 10_000;
const DELETE_TIMEOUT_MS = 5_000;

/**
 * A ratings request that failed. `code` is the server's error code, or null for a
 * network error, a timeout or a body with no code. `status` is null when no
 * response came back. `retryAfter` is the seconds a 429 asked to wait.
 *
 * Two codes are the client's own, both with status null and not retryable:
 * `'deleting'` means deleteServerRatings() is under way or done for this key, so
 * the vote or enrollment was refused or stopped rather than write the key back;
 * `'cancelled'` means the caller's signal stopped a vote before it was sent.
 */
export class RatingsApiError extends Error {
    readonly code: string | null;
    readonly status: number | null;
    readonly retryable: boolean;
    declare readonly retryAfter?: number;

    constructor(message: string, code: string | null, status: number | null, retryable: boolean, retryAfter?: number) {
        super(message);
        this.name = 'RatingsApiError';
        this.code = code;
        this.status = status;
        this.retryable = retryable;
        if (retryAfter !== undefined) this.retryAfter = retryAfter;
    }
}

function deletingError(): RatingsApiError {
    return new RatingsApiError('This device is deleting its ratings.', 'deleting', null, false);
}

function retryAfterSeconds(res: Response): number | undefined {
    const header = res.headers.get('Retry-After');
    if (!header) return undefined;
    if (/^\d+$/.test(header.trim())) return Number(header.trim());
    const at = Date.parse(header);
    return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

/**
 * One request with its own timer: 10 seconds for enroll and votes, 5 for delete.
 * Bare JSON, no cache, and no credentials beyond the defaults. Resolves with the
 * parsed 2xx body. `signal` aborts it early, as a delete does to an enrollment.
 */
async function call(route: Route, method: Method, timeoutMs: number, body?: object, signal?: AbortSignal): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', onAbort);
    let res: Response;
    let text: string;
    try {
        res = await fetch(route, {
            method,
            headers: body ? { 'Content-Type': 'application/json' } : undefined,
            body: body ? JSON.stringify(body) : undefined,
            cache: 'no-store',
            signal: controller.signal,
        });
        noteServerDate(res);
        text = await res.text();
    } catch {
        const why = controller.signal.aborted ? 'timed out' : 'could not reach the server';
        throw new RatingsApiError(`${route} ${why}.`, null, null, true);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
    }

    let data: unknown = null;
    try {
        data = JSON.parse(text);
    } catch {
        // Not JSON: a proxy's error page, say. Judged by its status alone.
    }

    if (!res.ok) {
        const code = typeof (data as { error?: unknown } | null)?.error === 'string' ? (data as { error: string }).error : null;
        const retryable = res.status === 429 || res.status >= 500;
        const retryAfter = res.status === 429 ? retryAfterSeconds(res) : undefined;
        throw new RatingsApiError(`${route} answered ${res.status}${code ? ` ${code}` : ''}.`, code, res.status, retryable, retryAfter);
    }
    return data;
}

function unexpected(route: Route): RatingsApiError {
    return new RatingsApiError(`${route} sent an answer of the wrong shape.`, null, 200, false);
}

async function sign(key: CryptoKey, message: string): Promise<string> {
    return toBase64Url(await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(message)));
}

/**
 * Builds (and signs) a body, sends it, and on clock_skew signs once more: call() has
 * already taken the offset from that response's Date. Shared by votes and delete.
 * `recover`, if given, sees each RatingsApiError first; true means build and send again.
 */
async function sendSigned(
    route: Route,
    method: Method,
    timeoutMs: number,
    build: () => Promise<object>,
    recover?: (e: RatingsApiError) => Promise<boolean>,
): Promise<unknown> {
    let skewCorrected = false;
    for (;;) {
        // Signed at send time, and again for each resend, since time has passed.
        const body = await build();
        try {
            return await call(route, method, timeoutMs, body);
        } catch (e) {
            if (!(e instanceof RatingsApiError)) throw e;
            if (recover && (await recover(e))) continue;
            if (e.code === 'clock_skew' && !skewCorrected) {
                skewCorrected = true;
                continue;
            }
            throw e;
        }
    }
}

async function enrollOnce(identity: Identity, signal: AbortSignal): Promise<void> {
    const challenge = (await call('/api/enroll/challenge', 'GET', TIMEOUT_MS, undefined, signal)) as {
        token?: unknown;
        difficulty?: unknown;
    } | null;
    const token = challenge?.token;
    const difficulty = challenge?.difficulty;
    if (typeof token !== 'string' || !Number.isInteger(difficulty) || (difficulty as number) < 0 || (difficulty as number) > 256) {
        throw unexpected('/api/enroll/challenge');
    }

    const publicKey = identity.publicKeyRaw;
    // Solve time doesn't count toward a timeout: the POST's timer starts in call(), after this.
    const counter = await solve(token, publicKey, difficulty as number, signal);
    const signature = await sign(identity.privateKey, `lwtv-enroll:v1:${token}:${publicKey}`);

    // The last moment to stop. Once the POST is sent it is not aborted: aborting a request
    // already on the wire doesn't un-send it, and the server could then enroll the key after
    // the DELETE. deleteServerRatings() waits for it to finish instead.
    if (signal.aborted) throw deletingError();
    const result = (await call('/api/enroll', 'POST', TIMEOUT_MS, { publicKey, token, counter, signature })) as {
        enrolled?: unknown;
    } | null;
    if (result?.enrolled !== true) throw unexpected('/api/enroll');
}

// One enrollment at a time per key, shared by every caller that needs it, and the
// controller a delete uses to stop it.
const enrolling = new Map<string, { pending: Promise<void>; controller: AbortController }>();

// Keys whose server delete is under way, or done and about to be wiped from this device.
const deleting = new Set<string>();

// Keys the server has confirmed deleted. Their flag is never cleared, even by a later failed delete.
const deleted = new Set<string>();

// One delete at a time per key, shared by every caller.
const deletes = new Map<string, Promise<void>>();

// Votes asleep in nextTimestamp(). A delete wakes them, so its drain doesn't wait out the sleep.
const sleepers = new Set<() => void>();

// Keys another tab says it is deleting. Cleared when that tab says its delete failed.
const remoteDeleting = new Set<string>();

/** True while this tab or another is deleting the key, or once a delete for it succeeded. */
function refused(key: string): boolean {
    return deleting.has(key) || remoteDeleting.has(key);
}

/** Stops this tab's unsent work for a key: wakes sleeping votes, aborts an enrollment not yet posted. */
function stopUnsent(key: string): void {
    for (const wake of [...sleepers]) wake();
    enrolling.get(key)?.controller.abort();
}

let listeningOn: BroadcastChannel | null = null;

function post(message: StoreMessage): void {
    listen();
    channel().postMessage(message);
}

function onMessage(event: MessageEvent<StoreMessage>): void {
    const data = event.data;
    if (data?.type === 'ratings-delete-query') {
        // A tab that just opened: tell it about this tab's deletes.
        for (const key of deleting) post({ type: 'ratings-delete', key, state: deleted.has(key) ? 'done' : 'started' });
        return;
    }
    if (data?.type !== 'ratings-delete' || typeof data.key !== 'string') return;
    switch (data.state) {
        case 'started':
            remoteDeleting.add(data.key);
            stopUnsent(data.key);
            break;
        case 'failed':
            remoteDeleting.delete(data.key);
            break;
        case 'done':
            // As for this tab's own delete: refused for good, until the wipe reloads the tab.
            deleted.add(data.key);
            deleting.add(data.key);
            remoteDeleting.delete(data.key);
            break;
    }
}

/**
 * Listens on the store channel for other tabs' deletes, and the first time asks whether
 * one is under way, so a tab opened or reloaded mid-delete refuses votes too. Runs at
 * load and again from each entry point, in case the channel was replaced.
 */
function listen(): void {
    const bc = channel();
    if (bc === listeningOn) return;
    bc.addEventListener('message', onMessage as EventListener);
    const first = listeningOn === null;
    listeningOn = bc;
    if (first) bc.postMessage({ type: 'ratings-delete-query' } satisfies StoreMessage);
}

listen();

/**
 * Fetches a challenge, solves it in a worker, and enrolls the key. A key that's
 * already enrolled succeeds too. On bad_challenge it solves one fresh challenge.
 * Rejects with code `'deleting'` while deleteServerRatings() is under way for the key.
 */
export function enroll(identity: Identity): Promise<void> {
    listen();
    const key = identity.publicKeyRaw;
    if (refused(key)) return Promise.reject(deletingError());
    let entry = enrolling.get(key);
    if (!entry) {
        const controller = new AbortController();
        const { signal } = controller;
        const pending = (async () => {
            try {
                try {
                    await enrollOnce(identity, signal);
                } catch (e) {
                    if (!(e instanceof RatingsApiError) || e.code !== 'bad_challenge') throw e;
                    await enrollOnce(identity, signal);
                }
            } catch (e) {
                // Whatever an abort surfaced as (AbortError, a "timed out"), it was a delete.
                if (signal.aborted) throw deletingError();
                throw e;
            }
        })().finally(() => {
            if (enrolling.get(key)?.pending === pending) enrolling.delete(key);
        });
        entry = { pending, controller };
        enrolling.set(key, entry);
    }
    return entry.pending;
}

// Per show: the tail of its queue, and the last timestamp sent for it.
const queues = new Map<number, Promise<unknown>>();
const lastSent = new Map<number, number>();

/** The server's timestamp window, in seconds: no stored vote can be signed further ahead. */
const MAX_STORED_AHEAD = 600;

/**
 * Waits, if need be, so this show's timestamp is strictly later than the last one sent.
 * Rejects with `'deleting'` once a delete starts for the key, waking early to do so.
 */
async function nextTimestamp(showId: number, key: string): Promise<number> {
    for (;;) {
        if (refused(key)) throw deletingError();
        let last = lastSent.get(showId);
        const now = serverNow();
        // Kept after a failure and signed on a clock far ahead: the server's window is 600 s,
        // so no stored vote can be later than that. Drop it rather than wait it out.
        if (last !== undefined && last - now > MAX_STORED_AHEAD) {
            lastSent.delete(showId);
            last = undefined;
        }
        if (last === undefined || now > last) return now;
        await new Promise<void>((resolve) => {
            const wake = () => {
                clearTimeout(timer);
                sleepers.delete(wake);
                resolve();
            };
            const timer = setTimeout(wake, msUntilAfter(last));
            sleepers.add(wake);
        });
    }
}

/** What a send can do to a show's vote: set it, or (null) take it back. */
type Change = Stars | null;

/**
 * `onCheck` is called as a vote's first-rating check (the enrollment puzzle) begins.
 * `signal` cancels a vote not yet sent: it rejects with code `'cancelled'`. An
 * enrollment already under way carries on, since an enrolled key is harmless.
 */
export type SendOptions = { onCheck?(): void; signal?: AbortSignal };

function cancelledError(): RatingsApiError {
    return new RatingsApiError('The rating was cancelled before it was sent.', 'cancelled', null, false);
}

async function send(identity: Identity, showId: number, stars: Change, options: SendOptions): Promise<void> {
    const withdrawing = stars === null;
    const route: Route = withdrawing ? '/api/ratings/withdraw' : '/api/ratings';
    let enrolled = false;
    let before: number | undefined;
    let result: { saved?: unknown; withdrawn?: unknown } | null;
    try {
        result = (await sendSigned(
            route,
            'POST',
            TIMEOUT_MS,
            async () => {
                // A change queued behind another, or resent, must not reach a key being deleted.
                // Checked again after each await: a delete may have started meanwhile.
                const key = identity.publicKeyRaw;
                if (refused(key)) throw deletingError();
                if (options.signal?.aborted) throw cancelledError();
                const timestamp = await nextTimestamp(showId, key);
                const message = withdrawing
                    ? `lwtv-withdraw:v1:${showId}:${timestamp}`
                    : `lwtv-rating:v1:${showId}:${stars}:${timestamp}`;
                const signature = await sign(identity.privateKey, message);
                if (refused(key)) throw deletingError();
                // The last moment to stop: once sent, a vote can't be un-sent.
                if (options.signal?.aborted) throw cancelledError();
                before = lastSent.get(showId);
                lastSent.set(showId, timestamp);
                const base = { showId, timestamp, publicKey: identity.publicKeyRaw, signature };
                return withdrawing ? base : { ...base, stars };
            },
            async (e) => {
                if (e.code === 'unknown_key' || e.code === 'clock_skew') {
                    // The server stored nothing, so this timestamp mustn't hold back the next.
                    if (before === undefined) lastSent.delete(showId);
                    else lastSent.set(showId, before);
                }
                // A key the server doesn't know has no vote to take back.
                if (e.code === 'unknown_key' && !enrolled && !withdrawing) {
                    enrolled = true;
                    options.onCheck?.();
                    await enroll(identity);
                    return true;
                }
                return false;
            },
        )) as { saved?: unknown; withdrawn?: unknown } | null;
    } catch (e) {
        if (withdrawing && e instanceof RatingsApiError && e.code === 'unknown_key') return;
        throw e;
    }
    if ((withdrawing ? result?.withdrawn : result?.saved) !== true) throw unexpected(route);
}

/** Queues a change behind this show's earlier ones. A failure must not stop the next. */
function enqueue(identity: Identity, showId: number, stars: Change, options: SendOptions): Promise<void> {
    listen();
    if (refused(identity.publicKeyRaw)) return Promise.reject(deletingError());
    const previous = queues.get(showId) ?? Promise.resolve();
    const result = previous.then(() => send(identity, showId, stars, options));
    const tail = result.catch(() => undefined);
    queues.set(showId, tail);
    void tail.then(() => {
        if (queues.get(showId) === tail) queues.delete(showId);
    });
    return result;
}

/**
 * Signs and sends one vote. Votes for one show go one at a time, each with a
 * later timestamp than the last. On unknown_key it enrolls once and resends,
 * calling `onCheck` as the enrollment starts; on clock_skew it corrects the clock
 * and signs once more. Rejects with code `'deleting'` while deleteServerRatings()
 * is under way for the key.
 */
export function sendRating(identity: Identity, showId: number, stars: Stars, options: SendOptions = {}): Promise<'saved'> {
    if (!Number.isInteger(showId) || showId < 1 || ![1, 2, 3, 4, 5].includes(stars)) {
        return Promise.reject(new RangeError('A rating needs a show id and 1 to 5 stars.'));
    }
    return enqueue(identity, showId, stars, options).then(() => 'saved' as const);
}

/**
 * Takes back this key's vote for one show. Queued with the show's votes, so a
 * withdrawal sent after a vote is signed later than it. A key the server doesn't
 * know has no vote, so unknown_key resolves without enrolling. Rejects with code
 * `'deleting'` while deleteServerRatings() is under way for the key.
 */
export function withdrawRating(identity: Identity, showId: number): Promise<'withdrawn'> {
    if (!Number.isInteger(showId) || showId < 1) {
        return Promise.reject(new RangeError('A withdrawal needs a show id.'));
    }
    return enqueue(identity, showId, null, {}).then(() => 'withdrawn' as const);
}

/**
 * Deletes this key's votes and the key from the server (a signed DELETE, 5-second
 * timeout, clock_skew handled as for a vote). Resolves on `{ deleted: true }`, which
 * the server sends for an unknown key too, and otherwise rejects with RatingsApiError.
 *
 * First it stops this module writing the key back: new votes and enrollments for the
 * key reject with `'deleting'`, an enrollment still fetching or solving is aborted, and
 * it waits for every vote in flight, so none can meet unknown_key and re-enroll after
 * the DELETE. A vote not yet sent (queued, waiting for a timestamp, signing) rejects
 * with `'deleting'` instead. On success it forgets the queues, timestamps and enrollment
 * and stays in that state for good, since the device is about to wipe. On failure votes
 * work again, unless an earlier delete for the key succeeded.
 *
 * Other tabs are told on the store channel before the DELETE is signed, and refuse the
 * key the same way; they hear the outcome too. Their requests already sent may finish.
 *
 * Concurrent calls for one key share one delete.
 */
export function deleteServerRatings(identity: Identity): Promise<void> {
    const key = identity.publicKeyRaw;
    let pending = deletes.get(key);
    if (!pending) {
        pending = deleteOnce(identity).finally(() => {
            if (deletes.get(key) === pending) deletes.delete(key);
        });
        deletes.set(key, pending);
    }
    return pending;
}

async function deleteOnce(identity: Identity): Promise<void> {
    const key = identity.publicKeyRaw;
    deleting.add(key);
    // Other tabs stop too. Their requests already sent may still land: a vote then meets
    // unknown_key and can't enroll again, since they refuse the key from here on.
    post({ type: 'ratings-delete', key, state: 'started' });
    stopUnsent(key);
    try {
        const entry = enrolling.get(key);
        // Queue tails never reject; an enrollment may.
        await Promise.all([...queues.values(), entry?.pending.catch(() => undefined)]);

        const result = (await sendSigned('/api/ratings', 'DELETE', DELETE_TIMEOUT_MS, async () => {
            const timestamp = serverNow();
            const signature = await sign(identity.privateKey, `lwtv-delete:v1:${key}:${timestamp}`);
            return { publicKey: key, timestamp, signature };
        })) as { deleted?: unknown } | null;
        if (result?.deleted !== true) throw unexpected('/api/ratings');
    } catch (e) {
        if (!deleted.has(key)) {
            deleting.delete(key);
            post({ type: 'ratings-delete', key, state: 'failed' });
        }
        throw e;
    }
    deleted.add(key);
    post({ type: 'ratings-delete', key, state: 'done' });
    // Votes are queued per show, not per key, and this device has one key.
    queues.clear();
    lastSent.clear();
    enrolling.delete(key);
}

/** Test helper: forget queues, timestamps, enrollments and the clock offset. Not part of the public API. */
export function __resetRatingsForTests(): void {
    queues.clear();
    lastSent.clear();
    enrolling.clear();
    deleting.clear();
    deleted.clear();
    deletes.clear();
    remoteDeleting.clear();
    __resetClockForTests();
}
