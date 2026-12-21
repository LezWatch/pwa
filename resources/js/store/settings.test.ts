import { test, expect, beforeEach } from 'vitest';
import {
    closeDb,
    getDb,
    assertWritable,
    markWiped,
    setPendingDelete,
    isDeletePendingNow,
    StoreWipedError,
    __resetForTests,
} from './db';
import {
    defaultSettings,
    getSettings,
    saveSettings,
    resetFilters,
    validateSettings,
    SettingsError,
} from './settings';

beforeEach(() => {
    // test-setup.ts has already swapped in a fresh IDBFactory.
    closeDb();
    __resetForTests();
});

test('getSettings on an empty database returns the defaults', async () => {
    expect(await getSettings()).toEqual(defaultSettings());
    expect(defaultSettings()).toEqual({
        schema: 1,
        setupComplete: false,
        region: null,
        services: 'all',
        tropes: {},
        genres: {},
        hideQueerDeath: true,
        triggers: 'show-all',
        starsOnly: false,
        starTiers: ['gold', 'silver', 'bronze'],
        showAnti: false,
        hideWatched: false,
        hideLowRated: false,
        ratedOnly: false,
        sort: 'on-air',
    });
});

test('defaultSettings returns a fresh object each time', () => {
    const a = defaultSettings();
    a.starTiers.push('gold');
    a.tropes[1] = 'include';
    expect(defaultSettings().starTiers).toEqual(['gold', 'silver', 'bronze']);
    expect(defaultSettings().tropes).toEqual({});
});

test('saveSettings changes one field and leaves the rest at default', async () => {
    await saveSettings({ region: 'CA' });
    expect(await getSettings()).toEqual({ ...defaultSettings(), region: 'CA' });
});

test('concurrent saves both land (RF2)', async () => {
    await Promise.all([
        saveSettings({ tropes: { 101: 'include' } }),
        saveSettings({ hideQueerDeath: false }),
    ]);
    const s = await getSettings();
    expect(s.tropes).toEqual({ 101: 'include' });
    expect(s.hideQueerDeath).toBe(false);
});

test('invalid patches reject with SettingsError and store nothing (RF3)', async () => {
    await saveSettings({ region: 'US' });
    const before = await getSettings();

    await expect(saveSettings({ triggers: 'hide-low' as never })).rejects.toBeInstanceOf(SettingsError);
    await expect(saveSettings({ region: 'usa' })).rejects.toBeInstanceOf(SettingsError);
    await expect(saveSettings({ tropes: { 101: 'maybe' as never } })).rejects.toBeInstanceOf(SettingsError);

    expect(await getSettings()).toEqual(before);
});

test('a partial stored record is filled with defaults (RF4)', async () => {
    const db = await getDb();
    await db.put('settings', { schema: 1, region: 'US' } as never, 'current');
    expect(await getSettings()).toEqual({ ...defaultSettings(), region: 'US' });
});

/** A record as 0.4.0 saved it: onAirFirst, and no sort or hide switches. */
function record040(onAirFirst?: boolean) {
    const { sort: _s, hideWatched: _w, hideLowRated: _r, ...old } = { ...defaultSettings(), region: 'US', setupComplete: true };
    return onAirFirst === undefined ? old : { ...old, onAirFirst };
}

test('a record saved before onAirFirst existed loads as on air first', async () => {
    const db = await getDb();
    await db.put('settings', record040() as never, 'current');
    expect((await getSettings()).sort).toBe('on-air');
});

test('older settings load as their old order: onAirFirst on is on air first, off is best match', async () => {
    const db = await getDb();
    await db.put('settings', record040(true) as never, 'current');
    expect((await getSettings()).sort).toBe('on-air');
    await db.put('settings', record040(false) as never, 'current');
    const s = await getSettings();
    expect(s.sort).toBe('best');
    expect(s).not.toHaveProperty('onAirFirst');
});

test('older settings load with nothing hidden by watched or rating', async () => {
    const db = await getDb();
    await db.put('settings', record040(false) as never, 'current');
    const s = await getSettings();
    expect(s.hideWatched).toBe(false);
    expect(s.hideLowRated).toBe(false);
    expect(s.ratedOnly).toBe(false);
});

test('"Only shows I\'ve rated" saves, a non-boolean is refused, and Reset turns it off', async () => {
    await saveSettings({ ratedOnly: true, region: 'US' });
    expect((await getSettings()).ratedOnly).toBe(true);
    await expect(saveSettings({ ratedOnly: 'yes' as never })).rejects.toBeInstanceOf(SettingsError);
    expect((await getSettings()).ratedOnly).toBe(true);
    const reset = await resetFilters();
    expect(reset).toMatchObject({ ratedOnly: false, region: 'US' });
});

test('the first save after loading an old record keeps its order and drops onAirFirst', async () => {
    const db = await getDb();
    await db.put('settings', record040(false) as never, 'current');
    await saveSettings({ hideWatched: true });
    const stored = await db.get('settings', 'current');
    expect(stored).toMatchObject({ sort: 'best', hideWatched: true });
    expect(stored).not.toHaveProperty('onAirFirst');
});

test('a saved sort wins over a leftover onAirFirst', () => {
    expect(validateSettings({ ...defaultSettings(), sort: 'newest', onAirFirst: true }).sort).toBe('newest');
});

test('a record saved before genres existed comes back with none chosen', async () => {
    const db = await getDb();
    const { genres: _, ...old } = { ...defaultSettings(), region: 'US', tropes: { 7: 'include' as const } };
    await db.put('settings', old as never, 'current');
    const s = await getSettings();
    expect(s.genres).toEqual({});
    expect(s.tropes).toEqual({ 7: 'include' });
    expect(s.schema).toBe(1);
});

test('genres save, and a bad entry is refused', async () => {
    await saveSettings({ genres: { 301: 'include', 302: 'exclude' } });
    expect((await getSettings()).genres).toEqual({ 301: 'include', 302: 'exclude' });
    await expect(saveSettings({ genres: { 301: 'any' } as never })).rejects.toBeInstanceOf(SettingsError);
    expect((await getSettings()).genres).toEqual({ 301: 'include', 302: 'exclude' });
});

test('each sort order saves, and an unknown one is refused', async () => {
    for (const sort of ['best', 'on-air', 'newest', 'oldest', 'recent'] as const) {
        await saveSettings({ sort });
        expect((await getSettings()).sort).toBe(sort);
    }
    await expect(saveSettings({ sort: 'random' as never })).rejects.toBeInstanceOf(SettingsError);
    expect((await getSettings()).sort).toBe('recent');
});

test('the hide switches save, and a non-boolean is refused', async () => {
    await saveSettings({ hideWatched: true, hideLowRated: true });
    expect(await getSettings()).toMatchObject({ hideWatched: true, hideLowRated: true });
    await expect(saveSettings({ hideWatched: 'yes' as never })).rejects.toBeInstanceOf(SettingsError);
    await expect(saveSettings({ hideLowRated: 1 as never })).rejects.toBeInstanceOf(SettingsError);
    expect(await getSettings()).toMatchObject({ hideWatched: true, hideLowRated: true });
});

test('an invalid stored record makes getSettings throw SettingsError', async () => {
    const db = await getDb();
    await db.put('settings', { schema: 1, region: 'nope' } as never, 'current');
    await expect(getSettings()).rejects.toBeInstanceOf(SettingsError);
});

test('resetFilters keeps region, services and setupComplete only, and puts the order back to on air first', async () => {
    await saveSettings({
        region: 'GB',
        services: ['netflix'],
        tropes: { 7: 'exclude' },
        genres: { 301: 'include' },
        triggers: 'hide-any',
        setupComplete: true,
        hideQueerDeath: false,
        starsOnly: true,
        starTiers: ['gold'],
        showAnti: true,
        hideWatched: true,
        hideLowRated: true,
        sort: 'oldest',
    });
    const s = await resetFilters();
    expect(s).toEqual({
        ...defaultSettings(),
        region: 'GB',
        services: ['netflix'],
        setupComplete: true,
    });
    expect(s.sort).toBe('on-air');
    expect(s.hideWatched).toBe(false);
    expect(s.hideLowRated).toBe(false);
    expect(s.genres).toEqual({});
    expect(await getSettings()).toEqual(s);
});

test('validateSettings checks each rule and drops unknown keys', () => {
    const ok = defaultSettings();
    expect(validateSettings({ ...ok, extra: 1 })).toEqual(ok);
    expect(validateSettings(ok)).not.toBe(ok);

    const bad: unknown[] = [
        null,
        'x',
        { ...ok, schema: 2 },
        { ...ok, setupComplete: 'yes' },
        { ...ok, hideQueerDeath: 1 },
        { ...ok, starsOnly: null },
        { ...ok, showAnti: 'no' },
        // A bad onAirFirst still fails on an old record, which has no sort to load instead.
        { ...ok, sort: undefined, onAirFirst: 'no' },
        { ...ok, sort: 'random' },
        { ...ok, sort: null },
        { ...ok, hideWatched: 'no' },
        { ...ok, hideLowRated: null },
        { ...ok, region: 'us' },
        { ...ok, region: 'USA' },
        { ...ok, services: 'some' },
        { ...ok, services: [''] },
        { ...ok, services: [1] },
        { ...ok, tropes: { abc: 'include' } },
        { ...ok, tropes: { 0: 'include' } },
        { ...ok, tropes: { '1.5': 'include' } },
        { ...ok, tropes: { 1: 'any' } },
        { ...ok, genres: null },
        { ...ok, genres: [] },
        { ...ok, genres: { abc: 'include' } },
        { ...ok, genres: { 0: 'include' } },
        { ...ok, genres: { 1: 'any' } },
        { ...ok, starTiers: ['gold', 'gold'] },
        { ...ok, starTiers: ['platinum'] },
        { ...ok, starTiers: 'gold' },
        { ...ok, triggers: 'hide-low' },
    ];
    for (const value of bad) {
        expect(() => validateSettings(value)).toThrow(SettingsError);
    }
    expect(validateSettings({ ...ok, region: 'US', services: ['a', 'b'], starTiers: [] }).starTiers).toEqual([]);
});

test('writes are refused once the tab is marked wiped', async () => {
    await saveSettings({ region: 'US' });
    markWiped();
    expect(() => assertWritable()).toThrow(StoreWipedError);
    await expect(saveSettings({ region: 'CA' })).rejects.toBeInstanceOf(StoreWipedError);
});

test('another connection asking to delete the database marks this tab wiped', async () => {
    await getDb();
    const deleted = new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase('lwtv');
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
    await deleted; // only succeeds if our connection closed itself
    expect(() => assertWritable()).toThrow(StoreWipedError);
});

test('a pending delete holds back saveSettings until it settles', async () => {
    let finish!: () => void;
    setPendingDelete(new Promise<void>((resolve) => (finish = resolve)));
    expect(isDeletePendingNow()).toBe(true);

    let saved = false;
    const p = saveSettings({ region: 'CA' }).then(() => (saved = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(saved).toBe(false);

    setPendingDelete(null);
    finish();
    await p;
    expect(saved).toBe(true);
    expect(isDeletePendingNow()).toBe(false);
    expect((await getSettings()).region).toBe('CA');
});
