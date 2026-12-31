import { test, expect, vi, beforeEach, afterEach } from 'vitest';
import { closeDb, getDb, __resetForTests } from './db';
import * as identityModule from './identity';
import { __resetKeySupportForTests, getIdentity, getOrCreateIdentity } from './identity';
import {
    setWatched,
    setRating,
    setLiked,
    setHidden,
    getRating,
    isLiked,
    listWatched,
    listRatings,
    listLiked,
    listHidden,
} from './shows';
import { getSettings, saveSettings } from './settings';
import { isOnWatchList, listWatchList, listWatchListRecords, setOnWatchList } from './watchlist';
import { setUsageCounts } from './usage';
import { MIN_ITERATIONS, encryptBackup, type BackupPlaintext } from './backup-format';
import { exportBackup } from './backup';
import { importBackup } from './import';
import { wipeEverything } from './wipe';

const PASS = 'correct horse';

const settings: BackupPlaintext['settings'] = {
    schema: 1,
    setupComplete: true,
    region: 'GB',
    services: ['netflix'],
    tropes: { 12: 'exclude' },
    genres: { 301: 'include' },
    hideQueerDeath: false,
    triggers: 'hide-high',
    starsOnly: true,
    starTiers: ['gold'],
    showAnti: true,
    hideWatched: true,
    hideLowRated: true,
    ratedOnly: false,
    sort: 'newest',
};

async function keyFixture(): Promise<NonNullable<BackupPlaintext['identity']>> {
    const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    return {
        alg: 'Ed25519',
        privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
        publicJwk: await crypto.subtle.exportKey('jwk', pair.publicKey),
        createdAt: 777,
    };
}

function base(identity: BackupPlaintext['identity'] = null): BackupPlaintext {
    return {
        schema: 1,
        exportedAt: 1795291200000,
        settings: structuredClone(settings),
        watched: [
            { showId: 20, watchedAt: 100 },
            { showId: 21, watchedAt: 200 },
        ],
        ratings: [{ showId: 20, value: 5, ratedAt: 300 }],
        identity,
    };
}

async function fileOf(plain: unknown, passphrase = PASS): Promise<Blob> {
    return new Blob([await encryptBackup(plain as BackupPlaintext, passphrase, MIN_ITERATIONS)]);
}

async function seedDevice() {
    await saveSettings({ region: 'US', setupComplete: true });
    await setWatched(5, true);
    await setRating(5, 3);
}

async function expectDeviceUntouched() {
    expect((await getSettings()).region).toBe('US');
    expect((await listWatched())).toEqual([5]);
    const ratings = await listRatings();
    expect(ratings).toHaveLength(1);
    expect(ratings[0]).toMatchObject({ showId: 5, value: 3 });
}

async function rejectsWith(p: Promise<unknown>, code: string) {
    await expect(p).rejects.toMatchObject({ name: 'BackupError', code });
}

beforeEach(() => {
    closeDb();
    __resetForTests();
    __resetKeySupportForTests();
});

afterEach(() => {
    vi.restoreAllMocks();
});

test('refuses a file over 5 MB, and non-JSON text, without deriving a key', async () => {
    await seedDevice();
    const derive = vi.spyOn(crypto.subtle, 'deriveKey');
    await rejectsWith(importBackup(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)]), PASS), 'not-a-backup');
    await rejectsWith(importBackup(new Blob(['x'.repeat(1024)]), PASS), 'not-a-backup');
    expect(derive).not.toHaveBeenCalled();
    await expectDeviceUntouched();
});

test('a wrong passphrase leaves the device alone', async () => {
    await seedDevice();
    await rejectsWith(importBackup(await fileOf(base()), 'wrong horse!'), 'wrong-passphrase-or-damaged');
    await expectDeviceUntouched();
});

const badContents: Array<[string, (p: any) => void]> = [
    ['a rating of 6', (p) => (p.ratings[0].value = 6)],
    ['a rating of 2.5', (p) => (p.ratings[0].value = 2.5)],
    ['a rating for an unwatched show', (p) => (p.ratings[0].showId = 99)],
    ['a negative showId', (p) => (p.watched[0].showId = -1)],
    ['a duplicate watched showId', (p) => (p.watched[1].showId = 20)],
    ['a duplicate rating showId', (p) => p.ratings.push({ showId: 20, value: 1, ratedAt: 1 })],
    ['bad settings', (p) => (p.settings.region = 'usa')],
    ['a wrong schema', (p) => (p.schema = 2)],
    ['a non-finite exportedAt', (p) => (p.exportedAt = 'now')],
    ['watched that is not an array', (p) => (p.watched = {})],
];

for (const [name, mutate] of badContents) {
    test(`rejects ${name} as invalid-contents and changes nothing`, async () => {
        await seedDevice();
        const plain: any = base();
        mutate(plain);
        await rejectsWith(importBackup(await fileOf(plain), PASS), 'invalid-contents');
        await expectDeviceUntouched();
    });
}

test('rejects a public key that does not match the private key', async () => {
    await seedDevice();
    const a = await keyFixture();
    const b = await keyFixture();
    const plain = base({ ...a, publicJwk: b.publicJwk });
    await rejectsWith(importBackup(await fileOf(plain), PASS), 'invalid-contents');
    await expectDeviceUntouched();
});

test('rejects a key that is not a JWK at all', async () => {
    await seedDevice();
    const a = await keyFixture();
    const plain = base({ ...a, privateJwk: { kty: 'nope' } });
    await rejectsWith(importBackup(await fileOf(plain), PASS), 'invalid-contents');
    await expectDeviceUntouched();
});

test('onto a device with no key, replaces everything', async () => {
    await saveSettings({ region: 'US', setupComplete: true });
    await setWatched(5, true);
    expect(await getIdentity()).toBeNull();
    const key = await keyFixture();
    await importBackup(await fileOf(base(key)), PASS);
    expect(await getSettings()).toEqual(settings);
    expect((await listWatched()).sort()).toEqual([20, 21]);
    expect(await listRatings()).toEqual([{ showId: 20, value: 5, ratedAt: 300 }]);
    const id = await getIdentity();
    expect(id?.publicKeyRaw).toBe(key.publicJwk.x);
    expect(id?.createdAt).toBe(777);
});

test('carries the sort order and the hide switches', async () => {
    await importBackup(await fileOf(base()), PASS);
    expect(await getSettings()).toMatchObject({ sort: 'newest', hideWatched: true, hideLowRated: true });
});

// Kept as saved even while the catalogue has no dates; the list falls back on its own (listOrder).
test('carries a recently added order', async () => {
    const b = base();
    b.settings = { ...b.settings, sort: 'recent' };
    await importBackup(await fileOf(b), PASS);
    expect((await getSettings()).sort).toBe('recent');
});

/** A backup as 0.4.0 wrote it: onAirFirst (if given), and no sort or hide switches. */
function backup040(onAirFirst?: boolean) {
    const old = base();
    const s = old.settings as Partial<BackupPlaintext['settings']> & { onAirFirst?: boolean };
    delete s.sort;
    delete s.hideWatched;
    delete s.hideLowRated;
    if (onAirFirst !== undefined) s.onAirFirst = onAirFirst;
    return old;
}
const restored040 = { ...settings, hideWatched: false, hideLowRated: false };

test('an older backup restores as its old order: onAirFirst on is on air first, off is best match', async () => {
    await importBackup(await fileOf(backup040(true)), PASS);
    expect(await getSettings()).toEqual({ ...restored040, sort: 'on-air' });
    await importBackup(await fileOf(backup040(false)), PASS);
    expect(await getSettings()).toEqual({ ...restored040, sort: 'best' });
});

test('a backup from before onAirFirst restores as on air first', async () => {
    await importBackup(await fileOf(backup040()), PASS);
    expect(await getSettings()).toEqual({ ...restored040, sort: 'on-air' });
});

test('a backup made before genres existed still imports, with none chosen', async () => {
    const old = base();
    delete (old.settings as Partial<BackupPlaintext['settings']>).genres;
    await importBackup(await fileOf(old), PASS);
    expect(await getSettings()).toEqual({ ...settings, genres: {} });
});

test('a key-less device imports a key-less backup without any option', async () => {
    await saveSettings({ region: 'US' });
    await setWatched(5, true);
    await importBackup(await fileOf(base()), PASS);
    expect((await listWatched()).sort()).toEqual([20, 21]);
    expect(await getIdentity()).toBeNull();
});

test('a different key, or none, needs confirmation; then replaces', async () => {
    await getOrCreateIdentity();
    await seedDevice();
    const before = (await getIdentity())!.publicKeyRaw;
    const key = await keyFixture();

    await rejectsWith(importBackup(await fileOf(base(key)), PASS), 'key-change-needs-confirmation');
    await rejectsWith(importBackup(await fileOf(base(null)), PASS), 'key-change-needs-confirmation');
    await expectDeviceUntouched();
    expect((await getIdentity())!.publicKeyRaw).toBe(before);

    await importBackup(await fileOf(base(key)), PASS, { allowKeyChange: true });
    expect((await getIdentity())!.publicKeyRaw).toBe(key.publicJwk.x);
    expect((await listWatched()).length).toBe(2);

    await importBackup(await fileOf(base(null)), PASS, { allowKeyChange: true });
    expect(await getIdentity()).toBeNull();
    expect(await listRatings()).toHaveLength(1);
});

test('the same key as the device needs no option', async () => {
    await getOrCreateIdentity();
    await seedDevice();
    const device = (await getIdentity())!;
    const same: NonNullable<BackupPlaintext['identity']> = {
        alg: 'Ed25519',
        privateJwk: await crypto.subtle.exportKey('jwk', device.privateKey),
        publicJwk: await crypto.subtle.exportKey('jwk', device.publicKey),
        createdAt: device.createdAt,
    };
    await importBackup(await fileOf(base(same)), PASS);
    expect((await getIdentity())!.publicKeyRaw).toBe(device.publicKeyRaw);
    expect((await listWatched()).length).toBe(2);
});

test('stored identity has only the known fields', async () => {
    const key = await keyFixture();
    (key as any).extra = 'x';
    await importBackup(await fileOf(base(key)), PASS);
    const db = await (await import('./db')).getDb();
    const record = await db.get('identity', 'primary');
    expect(Object.keys(record!).sort()).toEqual(
        ['alg', 'createdAt', 'id', 'privateKey', 'publicKey', 'publicKeyRaw'],
    );
});

test('another tab is told once after a successful import, and not after a failed one', async () => {
    await seedDevice();
    vi.resetModules();
    const tabB = await import('./index');
    const cb = vi.fn();
    const off = tabB.onReplaced(cb);

    await rejectsWith(importBackup(await fileOf({ ...base(), schema: 2 }), PASS), 'invalid-contents');
    await importBackup(await fileOf(base()), PASS, { allowKeyChange: true });

    await vi.waitFor(() => expect(cb).toHaveBeenCalledTimes(1), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 100));
    expect(cb).toHaveBeenCalledTimes(1);
    off();
});

test('a key that appears after the early check still needs confirmation', async () => {
    await getOrCreateIdentity();
    await seedDevice();
    const before = (await getIdentity())!.publicKeyRaw;
    const file = await fileOf(base(await keyFixture()));
    // The early check sees no key; the store actually holds one.
    vi.spyOn(identityModule, 'getIdentity').mockResolvedValueOnce(null);
    await rejectsWith(importBackup(file, PASS), 'key-change-needs-confirmation');
    await expectDeviceUntouched();
    expect((await getIdentity())!.publicKeyRaw).toBe(before);
});

test('publicKeyRaw comes from the imported key, not the spelling of the file\'s x', async () => {
    const key = await keyFixture();
    const canonical = key.publicJwk.x!;
    // The last of 43 characters carries 2 unused bits; setting one spells the same 32 bytes differently.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const last = alphabet.indexOf(canonical.at(-1)!);
    const odd = canonical.slice(0, -1) + alphabet[last ^ 1];
    expect(odd).not.toBe(canonical);
    key.publicJwk.x = odd;
    key.privateJwk.x = odd;

    await importBackup(await fileOf(base(key)), PASS);
    expect((await getIdentity())?.publicKeyRaw).toBe(canonical);
});

test('round trip keeps liked and hidden', async () => {
    await setLiked(31, true);
    await setLiked(7, true);
    await setHidden(40, true);
    await setHidden(12, true);
    const db = await getDb();
    const likedBefore = await db.getAll('liked');
    const hiddenBefore = await db.getAll('hidden');

    const { blob } = await exportBackup(PASS);
    await wipeEverything();
    expect(await listLiked()).toEqual([]);
    await importBackup(blob, PASS);

    expect(await listLiked()).toEqual([7, 31]);
    expect(await listHidden()).toEqual([12, 40]);
    const restored = await getDb();
    expect(await restored.getAll('liked')).toEqual(likedBefore);
    expect(await restored.getAll('hidden')).toEqual(hiddenBefore);
});

test('a backup without liked or hidden imports with both empty', async () => {
    await setLiked(5, true);
    await setHidden(6, true);
    await importBackup(await fileOf(base()), PASS);
    expect(await listLiked()).toEqual([]);
    expect(await listHidden()).toEqual([]);
});

const badMarks: Array<[string, (p: any) => void]> = [
    ['a liked entry for a show not in watched', (p) => (p.liked = [{ showId: 99, likedAt: 1 }])],
    [
        'a show in both liked and hidden',
        (p) => {
            p.liked = [{ showId: 21, likedAt: 1 }];
            p.hidden = [{ showId: 21, hiddenAt: 2 }];
        },
    ],
    [
        'a rated show in both liked and hidden',
        (p) => {
            p.liked = [{ showId: 20, likedAt: 1 }];
            p.hidden = [{ showId: 20, hiddenAt: 2 }];
        },
    ],
    ['a duplicate liked showId', (p) => (p.liked = [{ showId: 21, likedAt: 1 }, { showId: 21, likedAt: 2 }])],
    ['a duplicate hidden showId', (p) => (p.hidden = [{ showId: 8, hiddenAt: 1 }, { showId: 8, hiddenAt: 2 }])],
    ['a non-integer liked showId', (p) => (p.liked = [{ showId: 21.5, likedAt: 1 }])],
    ['a non-integer hidden showId', (p) => (p.hidden = [{ showId: '8', hiddenAt: 1 }])],
    ['a non-finite likedAt', (p) => (p.liked = [{ showId: 21, likedAt: null }])],
    ['a non-finite hiddenAt', (p) => (p.hidden = [{ showId: 8, hiddenAt: 'now' }])],
    ['a liked entry that is not an object', (p) => (p.liked = [21])],
    ['liked that is not an array', (p) => (p.liked = {})],
    ['hidden that is null', (p) => (p.hidden = null)],
];

for (const [name, mutate] of badMarks) {
    test(`rejects ${name} as invalid-contents and changes nothing`, async () => {
        await seedDevice();
        await setLiked(5, true);
        const plain: any = base();
        mutate(plain);
        await rejectsWith(importBackup(await fileOf(plain), PASS), 'invalid-contents');
        await expectDeviceUntouched();
        expect(await listHidden()).toEqual([]);
    });
}

test('drops a liked entry for a rated show and imports the rest', async () => {
    const plain: BackupPlaintext = {
        ...base(),
        watched: [
            { showId: 7, watchedAt: 100 },
            { showId: 8, watchedAt: 100 },
        ],
        ratings: [{ showId: 7, value: 5, ratedAt: 300 }],
        liked: [
            { showId: 7, likedAt: 400 },
            { showId: 8, likedAt: 500 },
        ],
    };
    await importBackup(await fileOf(plain), PASS);
    expect(await isLiked(7)).toBe(false);
    expect(await getRating(7)).toBe(5);
    expect(await listLiked()).toEqual([8]);
});

test('import restores the watch list', async () => {
    const plain: BackupPlaintext = {
        ...base(),
        watchlist: [
            { showId: 3, addedAt: 111 },
            { showId: 9, addedAt: 222 },
        ],
    };
    await importBackup(await fileOf(plain), PASS);
    expect(await listWatchListRecords()).toEqual([
        { showId: 3, addedAt: 111 },
        { showId: 9, addedAt: 222 },
    ]);
});

test('round trip keeps the watch list', async () => {
    await setOnWatchList(9, true);
    await setOnWatchList(3, true);
    const before = await listWatchListRecords();

    const { blob } = await exportBackup(PASS);
    await wipeEverything();
    expect(await listWatchList()).toEqual([]);
    await importBackup(blob, PASS);

    expect(await listWatchListRecords()).toEqual(before);
});

test('import replaces an existing watch list', async () => {
    await setOnWatchList(5, true);
    await setOnWatchList(6, true);
    // A backup from before the watch list: no `watchlist` field at all.
    const plain = base();
    expect('watchlist' in plain).toBe(false);
    await importBackup(await fileOf(plain), PASS);
    expect(await listWatchList()).toEqual([]);
    expect(await isOnWatchList(5)).toBe(false);
});

test('import replaces an existing watch list with the backup\'s', async () => {
    await setOnWatchList(5, true);
    await importBackup(await fileOf({ ...base(), watchlist: [{ showId: 8, addedAt: 1 }] }), PASS);
    expect(await listWatchList()).toEqual([8]);
});

test('an empty watchlist field imports as an empty list', async () => {
    await setOnWatchList(5, true);
    await importBackup(await fileOf({ ...base(), watchlist: [] }), PASS);
    expect(await listWatchList()).toEqual([]);
});

test('import drops a watch list entry that is also Not for me', async () => {
    const plain: BackupPlaintext = {
        ...base(),
        hidden: [{ showId: 4, hiddenAt: 10 }],
        watchlist: [
            { showId: 4, addedAt: 20 },
            { showId: 6, addedAt: 30 },
        ],
    };
    await importBackup(await fileOf(plain), PASS);
    expect(await listHidden()).toEqual([4]);
    expect(await listWatchList()).toEqual([6]);
});

test('a watch list entry needs no watched entry', async () => {
    await importBackup(await fileOf({ ...base(), watchlist: [{ showId: 77, addedAt: 1 }] }), PASS);
    expect(await listWatchList()).toEqual([77]);
    expect(await listWatched()).toEqual([20, 21]);
});

test('stored watch list entries have only the known fields', async () => {
    const plain: any = { ...base(), watchlist: [{ showId: 3, addedAt: 1, extra: 'x' }] };
    await importBackup(await fileOf(plain), PASS);
    expect(await listWatchListRecords()).toEqual([{ showId: 3, addedAt: 1 }]);
});

test('import keeps the usage record', async () => {
    await setUsageCounts(true);
    const before = await (await getDb()).get('settings', 'usage');
    expect(before).toBeDefined();
    await setOnWatchList(5, true);
    await importBackup(await fileOf({ ...base(), watchlist: [{ showId: 8, addedAt: 1 }] }), PASS);
    expect(await (await getDb()).get('settings', 'usage')).toEqual(before);
    expect(await listWatchList()).toEqual([8]);
});

const badWatchList: Array<[string, (p: any) => void]> = [
    ['a duplicate watch list showId', (p) => (p.watchlist = [{ showId: 8, addedAt: 1 }, { showId: 8, addedAt: 2 }])],
    [
        'a duplicate watch list showId that is also Not for me',
        (p) => {
            p.hidden = [{ showId: 8, hiddenAt: 1 }];
            p.watchlist = [{ showId: 8, addedAt: 1 }, { showId: 8, addedAt: 2 }];
        },
    ],
    ['a zero watch list showId', (p) => (p.watchlist = [{ showId: 0, addedAt: 1 }])],
    ['a negative watch list showId', (p) => (p.watchlist = [{ showId: -3, addedAt: 1 }])],
    ['a non-integer watch list showId', (p) => (p.watchlist = [{ showId: 8.5, addedAt: 1 }])],
    ['a string watch list showId', (p) => (p.watchlist = [{ showId: '8', addedAt: 1 }])],
    ['a non-finite addedAt', (p) => (p.watchlist = [{ showId: 8, addedAt: 'now' }])],
    ['a missing addedAt', (p) => (p.watchlist = [{ showId: 8 }])],
    ['a watch list entry that is not an object', (p) => (p.watchlist = [8])],
    ['watchlist that is not an array', (p) => (p.watchlist = { shows: [] })],
    ['watchlist that is null', (p) => (p.watchlist = null)],
];

for (const [name, mutate] of badWatchList) {
    test(`rejects ${name} as invalid-contents and changes nothing`, async () => {
        await seedDevice();
        await setOnWatchList(5, true);
        const plain: any = base();
        mutate(plain);
        await rejectsWith(importBackup(await fileOf(plain), PASS), 'invalid-contents');
        await expectDeviceUntouched();
        expect(await listWatchList()).toEqual([5]);
    });
}
