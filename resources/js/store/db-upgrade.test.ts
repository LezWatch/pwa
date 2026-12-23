import { test, expect, beforeEach, afterEach } from 'vitest';
import { openDB } from 'idb';
import { closeDb, DB_NAME, DB_VERSION, getDb, __resetForTests } from './db';

beforeEach(() => {
    closeDb();
    __resetForTests();
});

afterEach(() => closeDb());

test('upgrade from v1 keeps watched, ratings and settings and adds empty liked and hidden', async () => {
    const watched = { showId: 5, watchedAt: 100 };
    const rating = { showId: 5, value: 4, ratedAt: 200 };
    const settings = { region: 'CA', setupComplete: true };
    const old = await openDB(DB_NAME, 1, {
        upgrade(db) {
            db.createObjectStore('settings');
            db.createObjectStore('watched', { keyPath: 'showId' });
            db.createObjectStore('ratings', { keyPath: 'showId' });
            db.createObjectStore('identity');
        },
    });
    await old.put('watched', watched);
    await old.put('ratings', rating);
    await old.put('settings', settings, 'current');
    old.close();

    const db = await getDb();

    expect(db.version).toBe(2);
    expect(await db.getAll('watched')).toEqual([watched]);
    expect(await db.getAll('ratings')).toEqual([rating]);
    expect(await db.get('settings', 'current')).toEqual(settings);
    expect([...db.objectStoreNames]).toEqual(expect.arrayContaining(['liked', 'hidden']));
    expect(await db.count('liked')).toBe(0);
    expect(await db.count('hidden')).toBe(0);
});

test('a fresh install opens at v2 with all six stores', async () => {
    const db = await getDb();

    expect(db.version).toBe(2);
    expect([...db.objectStoreNames].sort()).toEqual(['hidden', 'identity', 'liked', 'ratings', 'settings', 'watched']);
});

// Do not raise this again after release without a plan for cached older builds: the service
// worker can serve an older build's page, and that code can't open a newer database. See db.ts.
test('the database version stays at 2', () => {
    expect(DB_VERSION).toBe(2);
});
