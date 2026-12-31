import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { version } from '../../../package.json';
import { exportBackup } from './backup';
import { decryptBackup } from './backup-format';
import { STORES, __resetForTests, closeDb, getDb } from './db';
import { importBackup } from './import';
import { getSettings, saveSettings } from './settings';
import {
    __resetUsageForTests,
    __usageRecordForTests,
    flushUsage,
    getUsageCounts,
    noteError,
    noteFeature,
    FEATURES,
    setUsageCounts,
    weekOf,
} from './usage';
import { wipeEverything, whenWipeFinishes } from './wipe';

// Wednesday 2026-12-09, in the ISO week of Monday 2026-12-07.
const WED = Date.UTC(2026, 11, 9, 15, 0, 0);
const DAY = 86_400_000;

interface Sent {
    route: string;
    body: unknown;
    init: RequestInit;
}

let sent: Sent[] = [];
let answer: () => Promise<Response> = async () => new Response(null, { status: 204 });

function stubFetch(): void {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (route: string, init: RequestInit) => {
            sent.push({ route, body: JSON.parse(String(init.body)), init });
            return answer();
        }),
    );
}

function at(ms: number): void {
    vi.setSystemTime(ms);
}

const record = __usageRecordForTests;

beforeEach(() => {
    closeDb();
    __resetForTests();
    __resetUsageForTests();
    vi.useFakeTimers({ toFake: ['Date'] });
    at(WED);
    sent = [];
    answer = async () => new Response(null, { status: 204 });
    stubFetch();
    vi.stubGlobal('navigator', { onLine: true });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

test('weekOf is the UTC Monday of the ISO week', () => {
    expect(weekOf(WED)).toBe('2026-12-07');
    expect(weekOf(Date.UTC(2026, 11, 7, 0, 0, 0))).toBe('2026-12-07');
    expect(weekOf(Date.UTC(2026, 11, 13, 23, 59, 59))).toBe('2026-12-07');
    expect(weekOf(Date.UTC(2026, 11, 14, 0, 0, 0))).toBe('2026-12-14');
    // Across a year: Thursday 2027-01-01 is in the week of Monday 2026-12-28.
    expect(weekOf(Date.UTC(2027, 0, 1, 12))).toBe('2026-12-28');
});

test('off by default: nothing is noted and nothing is sent', async () => {
    expect(await getUsageCounts()).toBe(false);

    await noteFeature('rated');
    await noteError('store');
    await flushUsage();

    expect(sent).toEqual([]);
    expect(await record()).toBeUndefined();
});

test('turning it on sends this week\'s ping with no flags, and only the fixed fields', async () => {
    await setUsageCounts(true);
    await flushUsage();

    expect(sent).toHaveLength(1);
    expect(sent[0].route).toBe('/api/usage');
    expect(sent[0].body).toEqual({ version, installed: false, features: [] });
    expect(Object.keys(sent[0].body as object).sort()).toEqual(['features', 'installed', 'version']);

    // No cookies, no referrer (the page's address can name a show), no cache.
    expect(sent[0].init).toMatchObject({
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        keepalive: true,
    });
    expect(sent[0].init.headers).toEqual({ 'Content-Type': 'application/json' });
});

test('one ping a week, however often the app opens', async () => {
    await setUsageCounts(true);
    await flushUsage();
    at(WED + 2 * DAY);
    await flushUsage();
    await flushUsage();

    expect(sent).toHaveLength(1);
});

test('installed comes from display-mode standalone, or navigator.standalone on iOS', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(display-mode: standalone)' }));
    await setUsageCounts(true);
    await flushUsage();
    expect((sent[0].body as { installed: boolean }).installed).toBe(true);

    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('navigator', { onLine: true, standalone: true });
    at(WED + 7 * DAY);
    await flushUsage();
    expect((sent[1].body as { installed: boolean }).installed).toBe(true);
});

test('next week, the ping carries last week\'s flags, once each, and not this week\'s', async () => {
    await setUsageCounts(true);
    await flushUsage();
    await noteFeature('rated');
    await noteFeature('filters');
    await noteFeature('rated');

    // Monday: a feature used before the ping goes belongs to this week, not last.
    at(Date.UTC(2026, 11, 14, 8));
    await noteFeature('help');
    await flushUsage();

    expect(sent[1].body).toEqual({ version, installed: false, features: ['filters', 'rated'] });

    // The week after, only 'help' (used on that Monday) is sent.
    at(Date.UTC(2026, 11, 21, 8));
    await flushUsage();
    expect(sent[2].body).toEqual({ version, installed: false, features: ['help'] });
});

test('search is a flag like the others, sent the week after', async () => {
    await setUsageCounts(true);
    await flushUsage();
    await noteFeature('search');
    at(Date.UTC(2026, 11, 14, 8));
    await flushUsage();
    expect(sent[1].body).toEqual({ version, installed: false, features: ['search'] });
});

test('tonight is the last flag on the list', () => {
    expect(FEATURES.at(-1)).toBe('tonight');
});

test('flags are dropped when the last ping was not the week before', async () => {
    await setUsageCounts(true);
    await flushUsage();

    // Offline all of next week: flags used then, but no ping that week.
    at(WED + 7 * DAY);
    vi.stubGlobal('navigator', { onLine: false });
    await noteFeature('watched');
    await flushUsage();
    expect(sent).toHaveLength(1);

    // The week after: last ping was two weeks back, so no flags at all.
    at(WED + 14 * DAY);
    vi.stubGlobal('navigator', { onLine: true });
    await flushUsage();
    expect(sent[1].body).toEqual({ version, installed: false, features: [] });
    expect((await record())?.used).toEqual({});
});

test('offline, nothing is sent; the next open that week tries again', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await setUsageCounts(true);
    await flushUsage();
    expect(sent).toEqual([]);

    vi.stubGlobal('navigator', { onLine: true });
    await flushUsage();
    expect(sent).toHaveLength(1);
});

test('a network error, a 429 or a 5xx gives the week back to try again', async () => {
    await setUsageCounts(true);
    await flushUsage();
    sent = [];

    at(WED + 7 * DAY);
    await noteFeature('show'); // this week; not sent until next week
    at(WED + 7 * DAY);
    for (const fail of [
        async () => {
            throw new TypeError('Failed to fetch');
        },
        async () => new Response('{"error":"too_many_requests"}', { status: 429 }),
        async () => new Response(null, { status: 503 }),
    ]) {
        answer = fail;
        await flushUsage();
    }
    answer = async () => new Response(null, { status: 204 });
    await flushUsage();
    await flushUsage();

    expect(sent).toHaveLength(4);
    expect((await record())?.week).toBe('2026-12-14');
});

test('any other refusal is not retried', async () => {
    answer = async () => new Response('{"error":"invalid_request"}', { status: 422 });
    await setUsageCounts(true);
    await flushUsage();
    await flushUsage();

    expect(sent).toHaveLength(1);
});

test('two tabs opening at once send one ping', async () => {
    await setUsageCounts(true);
    sent = [];
    let release!: () => void;
    answer = () =>
        new Promise<Response>((resolve) => {
            release = () => resolve(new Response(null, { status: 204 }));
        });

    vi.resetModules();
    const tabB = await import('./usage');

    const a = flushUsage();
    const b = tabB.flushUsage();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    release();
    await Promise.all([a, b]);

    expect(sent).toHaveLength(1);
});

test('errors: one count a day, with each kind once and no message', async () => {
    await setUsageCounts(true);
    await flushUsage();
    sent = [];

    await noteError('catalogue');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ route: '/api/usage/errors', body: { version, kinds: ['catalogue'] } });
    expect(sent[0].init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });

    // More errors today wait for tomorrow.
    await noteError('store');
    await noteError('store');
    await noteError('other');
    await flushUsage();
    expect(sent).toHaveLength(1);

    at(WED + DAY);
    await flushUsage();
    expect(sent[1].body).toEqual({ version, kinds: ['store', 'other'] });
    expect((await record())?.errors).toBeNull();

    // Nothing waiting: nothing sent.
    at(WED + 2 * DAY);
    await flushUsage();
    expect(sent).toHaveLength(2);
});

test('an error count that fails to send is kept for the next try', async () => {
    await setUsageCounts(true);
    await flushUsage();
    sent = [];
    answer = async () => {
        throw new TypeError('Failed to fetch');
    };

    await noteError('rating');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await flushUsage(); // let the failed send settle
    await noteError('worker');

    answer = async () => new Response(null, { status: 204 });
    await flushUsage();
    expect(sent[sent.length - 1].body).toEqual({ version, kinds: ['rating', 'worker'] });
});

test('kinds left from an older version are dropped, not counted against this one', async () => {
    await setUsageCounts(true);
    await flushUsage();
    const db = await getDb();
    await db.put('settings', { ...(await record())!, day: '2026-12-09', errors: { version: '0.0.1', kinds: ['store'] } }, 'usage');

    await noteError('other');
    at(WED + DAY);
    sent = [];
    await flushUsage();

    expect(sent[0].body).toEqual({ version, kinds: ['other'] });
});

test('turning it off clears the waiting flags and kinds, and sends nothing', async () => {
    await setUsageCounts(true);
    await flushUsage();
    await noteFeature('rated');
    await noteError('store'); // goes at once: the first today
    await noteError('other'); // waits for tomorrow
    await flushUsage(); // the send noteError started
    expect(sent.map((s) => s.route)).toEqual(['/api/usage', '/api/usage/errors']);
    sent = [];

    await setUsageCounts(false);
    expect(await getUsageCounts()).toBe(false);
    expect((await record())?.used).toEqual({});
    expect((await record())?.errors).toBeNull();

    // Nothing noted or sent while it's off.
    await noteFeature('help');
    await noteError('worker');
    at(WED + 7 * DAY);
    await flushUsage();
    expect(sent).toEqual([]);
    expect((await record())?.used).toEqual({});

    // Back on, nothing from before goes out.
    await setUsageCounts(true);
    await flushUsage();
    expect(sent).toEqual([{ route: '/api/usage', body: { version, installed: false, features: [] }, init: expect.anything() }]);
});

test('turning it off and on in one week does not ping twice', async () => {
    await setUsageCounts(true);
    await flushUsage();
    await setUsageCounts(false);
    await setUsageCounts(true);
    await flushUsage();

    expect(sent).toHaveLength(1);
});

test('the panic wipe clears the usage state with everything else', async () => {
    expect(STORES).toContain('settings');
    await setUsageCounts(true);
    await flushUsage();
    await noteFeature('rated');

    await wipeEverything();
    await whenWipeFinishes();
    closeDb();
    __resetForTests();

    expect(await getUsageCounts()).toBe(false);
    expect(await record()).toBeUndefined();
});

test('the usage state is not in the backup, and the setting is not in Settings', async () => {
    await setUsageCounts(true);
    await flushUsage();
    await noteFeature('backup');

    const { blob } = await exportBackup('correct horse battery');
    const plain = (await decryptBackup(await blob.text(), 'correct horse battery')) as unknown as Record<string, unknown>;

    expect(Object.keys(plain).sort()).toEqual(['exportedAt', 'hidden', 'identity', 'liked', 'ratings', 'schema', 'settings', 'watched', 'watchlist']);
    expect(JSON.stringify(plain)).not.toMatch(/usage|enabled|2026-12-07/);
    expect(Object.keys(await getSettings())).not.toContain('usage');
});

test('the usage state has no store of its own: it shares settings under its own key', async () => {
    await setUsageCounts(true);
    await saveSettings({ region: 'CA' });

    const db = await getDb();
    expect([...db.objectStoreNames]).not.toContain('usage');
    expect((await db.getAllKeys('settings')).sort()).toEqual(['current', 'usage']);
});

test('restoring a backup keeps this phone\'s usage state and setting', async () => {
    await setUsageCounts(true);
    await flushUsage();
    const { blob } = await exportBackup('correct horse battery');
    await setUsageCounts(false);
    await setUsageCounts(true);

    await importBackup(blob, 'correct horse battery');

    expect(await getUsageCounts()).toBe(true);
    expect((await record())?.week).toBe('2026-12-07');
});


test('only names from the fixed lists are ever sent, whatever the record holds', async () => {
    await setUsageCounts(true);
    await flushUsage();
    const db = await getDb();
    const state = (await record())!;
    await db.put(
        'settings',
        {
            ...state,
            used: { '2026-12-07': ['rated', 'US', 'rated', 'show-90001'] as never },
            errors: { version, kinds: ['store', 'TypeError: secret'] as never, extra: 'x' } as never,
        },
        'usage',
    );

    at(WED + 7 * DAY);
    sent = [];
    await flushUsage();

    expect(sent.map((s) => s.body)).toEqual([
        { version, installed: false, features: ['rated'] },
        { version, kinds: ['store'] },
    ]);
});
