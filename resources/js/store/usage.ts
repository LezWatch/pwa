// Anonymous usage and error counts (#171). Off until the person turns on "Send anonymous
// usage counts" in Settings. The phone decides whether it has been counted this week or
// today; the server only adds to totals. No request carries an ID, a key, a cookie, the
// page it came from, or the phone's own time, and no body names a filter value, a show,
// a rating or an error's text. See docs/privacy/usage.md.
import { version as APP_VERSION } from '../../../package.json';
import { readDb, writeTx } from './db';

/** Feature flags: a feature was used in a week, never what was chosen. */
export const FEATURES = ['filters', 'show', 'watched', 'rated', 'backup', 'help', 'search', 'tonight'] as const;
export type Feature = (typeof FEATURES)[number];

/** The kinds an error is sorted into. Only the kind leaves the phone. */
export const ERROR_KINDS = ['catalogue', 'store', 'rating', 'worker', 'other'] as const;
export type ErrorKind = (typeof ERROR_KINDS)[number];

/** Kept in its own record, not in Settings, and never in the backup. */
export interface UsageRecord {
    enabled: boolean;
    /** The Monday (UTC, YYYY-MM-DD) of the last week this phone sent a ping. */
    week: string | null;
    /** The UTC day (YYYY-MM-DD) this phone last sent an error count. */
    day: string | null;
    /** Features used, by the Monday of the week they were used in: this week and last only. */
    used: Record<string, Feature[]>;
    /** Error kinds waiting to be sent, with the version they happened in. */
    errors: { version: string; kinds: ErrorKind[] } | null;
}

/** The record's key in the `settings` store, beside `current` (the Settings). */
const KEY = 'usage';
const DAY_MS = 86_400_000;
const TIMEOUT_MS = 10_000;

function empty(): UsageRecord {
    return { enabled: false, week: null, day: null, used: {}, errors: null };
}

function isoDay(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

/** The Monday (UTC) of the ISO week `ms` falls in. */
export function weekOf(ms: number): string {
    const day = new Date(ms).getUTCDay(); // 0 is Sunday
    return isoDay(ms - ((day + 6) % 7) * DAY_MS);
}

/** Whether the app is running from the Home Screen. */
function installed(): boolean {
    try {
        if (globalThis.matchMedia?.('(display-mode: standalone)').matches) return true;
    } catch {
        // No matchMedia: not a window that could be installed.
    }
    return (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone === true;
}

function offline(): boolean {
    return globalThis.navigator?.onLine === false;
}

function read(): Promise<UsageRecord> {
    return readDb(empty, async (db) => ({ ...empty(), ...((await db.get('settings', KEY)) as UsageRecord | undefined) }));
}

/** Reads, changes and writes the record in one transaction, and returns what `change` returns. */
function update<R>(change: (record: UsageRecord) => R): Promise<R> {
    return writeTx(['settings'], async (tx) => {
        const record: UsageRecord = { ...empty(), ...((await tx.store.get(KEY)) as UsageRecord | undefined) };
        const result = change(record);
        await tx.store.put(record, KEY);
        return result;
    });
}

/** Only this week's and last week's flags are ever kept. */
function prune(record: UsageRecord, now: number): void {
    const keep = new Set([weekOf(now), weekOf(now - 7 * DAY_MS)]);
    for (const week of Object.keys(record.used)) {
        if (!keep.has(week)) delete record.used[week];
    }
}

/** Whether "Send anonymous usage counts" is on. Off by default. */
export async function getUsageCounts(): Promise<boolean> {
    return (await read()).enabled;
}

/**
 * Turns the counts on or off. Off clears the flags and error kinds waiting to be sent,
 * so nothing gathered while it was on goes out later. On sends this week's ping now,
 * if it is due.
 */
export async function setUsageCounts(on: boolean): Promise<void> {
    await update((record) => {
        record.enabled = on;
        if (!on) {
            record.used = {};
            record.errors = null;
        }
    });
    if (on) void flushUsage();
}

/** Notes that a feature was used this week. Does nothing while the counts are off; never rejects. */
export async function noteFeature(feature: Feature): Promise<void> {
    try {
        if (!(await read()).enabled) return;
        const now = Date.now();
        const week = weekOf(now);
        await update((record) => {
            if (!record.enabled) return;
            prune(record, now);
            const used = record.used[week] ?? [];
            if (!used.includes(feature)) record.used[week] = [...used, feature];
        });
    } catch {
        // Counting is best effort: a failure here must never reach the person.
    }
}

/**
 * Notes that an error of this kind happened, then sends today's count if none has gone
 * yet. Does nothing while the counts are off; never rejects.
 */
export async function noteError(kind: ErrorKind): Promise<void> {
    try {
        if (!(await read()).enabled) return;
        await update((record) => {
            if (!record.enabled) return;
            // Kinds still waiting from an older version are dropped rather than counted against
            // this one: a new release mustn't look broken for its predecessor's errors.
            const errors = record.errors;
            const pending = errors !== null && errors.version === APP_VERSION ? errors.kinds : [];
            if (!pending.includes(kind)) record.errors = { version: APP_VERSION, kinds: [...pending, kind] };
        });
    } catch {
        return;
    }
    void flushUsage();
}

type Outcome = 'sent' | 'retry' | 'drop';

/**
 * One bare POST. No credentials, no referrer (the page's address can name a show), and
 * keepalive so it isn't cut off if the app is closed. A network error, a 429 or a 5xx is
 * worth trying again later; any other refusal is not, and neither is a timeout: the server
 * may have counted a request whose answer never came, and counting it twice is worse.
 */
async function post(route: '/api/usage' | '/api/usage/errors', body: object): Promise<Outcome> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(route, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            cache: 'no-store',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            keepalive: true,
            signal: controller.signal,
        });
        if (res.ok) return 'sent';
        return res.status === 429 || res.status >= 500 ? 'retry' : 'drop';
    } catch {
        return controller.signal.aborted ? 'drop' : 'retry';
    } finally {
        clearTimeout(timer);
    }
}

/**
 * The weekly ping, if this phone hasn't sent one this ISO week. The week is claimed before
 * the request, so two tabs opening at once send one ping, and given back if it must be
 * retried. Flags go only when the last ping was in the week just before: then every flag
 * the server counts for last week comes from a phone it counted last week.
 */
async function sendPing(): Promise<void> {
    const now = Date.now();
    const week = weekOf(now);
    const lastWeek = weekOf(now - 7 * DAY_MS);

    const claim = await update((record) => {
        if (!record.enabled || record.week === week) return null;
        const used = record.week === lastWeek ? (record.used[lastWeek] ?? []) : [];
        // Only names from the fixed list, each once, whatever the record holds.
        const features = FEATURES.filter((name) => used.includes(name));
        const before = record.week;
        record.week = week;
        return { before, features };
    });
    if (!claim) return;

    const outcome = await post('/api/usage', { version: APP_VERSION, installed: installed(), features: claim.features });

    await update((record) => {
        if (outcome === 'retry') {
            if (record.week === week) record.week = claim.before;
            return;
        }
        // Sent, or refused for good: last week's flags are done with either way.
        delete record.used[lastWeek];
        prune(record, now);
    });
}

/** Today's error count, if one is waiting and none has gone today. Claimed like the ping. */
async function sendErrors(): Promise<void> {
    const today = isoDay(Date.now());

    const claim = await update((record) => {
        if (!record.enabled || !record.errors || record.errors.kinds.length === 0 || record.day === today) return null;
        const errors = record.errors;
        const before = record.day;
        record.errors = null;
        record.day = today;
        return { before, errors };
    });
    if (!claim) return;

    // Field by field, and only kinds from the fixed list, so nothing else the record holds can be sent.
    const kinds = ERROR_KINDS.filter((kind) => claim.errors.kinds.includes(kind));
    const outcome = kinds.length === 0 ? 'drop' : await post('/api/usage/errors', { version: claim.errors.version, kinds });
    if (outcome !== 'retry') return;

    await update((record) => {
        if (record.day === today) record.day = claim.before;
        // Turned off meanwhile: what was claimed stays cleared.
        if (!record.enabled) return;
        const pending = record.errors;
        if (!pending || pending.version !== claim.errors.version) {
            record.errors = pending ?? claim.errors;
            return;
        }
        record.errors = { version: pending.version, kinds: [...new Set([...claim.errors.kinds, ...pending.kinds])] };
    });
}

let flushing: Promise<void> | null = null;

/**
 * Sends whatever is due: the weekly ping, then the daily error count. Safe to call on every
 * open and every return to the app; does nothing while the counts are off or the phone is
 * offline, and never rejects.
 */
export function flushUsage(): Promise<void> {
    if (flushing) return flushing;
    flushing = (async () => {
        try {
            if (offline() || !(await read()).enabled) return;
            await sendPing();
            await sendErrors();
        } catch {
            // Best effort; the next open tries again.
        }
    })().finally(() => {
        flushing = null;
    });
    return flushing;
}

/** Test helper: the stored record as it is, or undefined. Not part of the public API. */
export function __usageRecordForTests(): Promise<UsageRecord | undefined> {
    return readDb(
        () => undefined,
        async (db) => (await db.get('settings', KEY)) as UsageRecord | undefined,
    );
}

/** Test helper. Not part of the public API. */
export function __resetUsageForTests(): void {
    flushing = null;
}
