import { test, expect, beforeEach } from 'vitest';
import { closeDb, getDb, __resetForTests, WATCHLIST_KEY } from './db';
import { isHidden, isLiked, isWatched, setHidden, setLiked, setRating, getRating, setWatched, ShowError } from './shows';
import { saveSettings, getSettings } from './settings';
import { isOnWatchList, listWatchList, listWatchListRecords, setOnWatchList } from './watchlist';

beforeEach(() => {
    closeDb();
    __resetForTests();
});

test('setOnWatchList adds and lists a show', async () => {
    await setOnWatchList(7, true);
    expect(await isOnWatchList(7)).toBe(true);
    expect(await isOnWatchList(8)).toBe(false);
    expect(await listWatchList()).toEqual([7]);
});

test('the list comes back sorted by id', async () => {
    await setOnWatchList(9, true);
    await setOnWatchList(3, true);
    await setOnWatchList(5, true);
    expect(await listWatchList()).toEqual([3, 5, 9]);
    expect((await listWatchListRecords()).map((e) => e.showId)).toEqual([3, 5, 9]);
});

test('an empty device has an empty watch list', async () => {
    expect(await listWatchList()).toEqual([]);
    expect(await isOnWatchList(7)).toBe(false);
});

test('removing takes it off', async () => {
    await setOnWatchList(7, true);
    await setOnWatchList(7, false);
    expect(await listWatchList()).toEqual([]);
    expect(await isOnWatchList(7)).toBe(false);
});

test('removing a show that is not on the list is a no-op', async () => {
    await setOnWatchList(3, true);
    await setOnWatchList(7, false);
    expect(await listWatchList()).toEqual([3]);
});

test('adding twice keeps the first addedAt', async () => {
    await setOnWatchList(7, true);
    const [first] = await listWatchListRecords();
    await new Promise((r) => setTimeout(r, 5));
    await setOnWatchList(7, true);
    const all = await listWatchListRecords();
    expect(all).toHaveLength(1);
    expect(all[0].addedAt).toBe(first.addedAt);
});

test('adding clears Not for me', async () => {
    await setHidden(7, true);
    await setOnWatchList(7, true);
    expect(await isHidden(7)).toBe(false);
    expect(await isOnWatchList(7)).toBe(true);
});

test('removing leaves Not for me alone', async () => {
    await setHidden(7, true);
    await setOnWatchList(7, false);
    expect(await isHidden(7)).toBe(true);
});

test('setHidden removes from watch list', async () => {
    await setOnWatchList(7, true);
    await setOnWatchList(8, true);
    await setHidden(7, true);
    expect(await listWatchList()).toEqual([8]);
    expect(await isHidden(7)).toBe(true);
});

test('clearing Not for me does not put a show back on the watch list', async () => {
    await setOnWatchList(7, true);
    await setHidden(7, true);
    await setHidden(7, false);
    expect(await listWatchList()).toEqual([]);
});

test('the watch list leaves Watched, Liked and the rating alone', async () => {
    await setLiked(7, true);
    await setWatched(8, true);
    await setRating(8, 4);
    await setOnWatchList(7, true);
    await setOnWatchList(8, true);
    await setOnWatchList(7, false);
    await setOnWatchList(8, false);
    expect(await isWatched(7)).toBe(true);
    expect(await isLiked(7)).toBe(true);
    expect(await isWatched(8)).toBe(true);
    expect(await getRating(8)).toBe(4);
});

test('Watched, Liked and the rating leave the watch list alone', async () => {
    await setOnWatchList(7, true);
    await setWatched(7, true);
    await setRating(7, 1);
    await setLiked(7, true);
    await setLiked(7, false);
    await setWatched(7, false);
    expect(await listWatchList()).toEqual([7]);
});

test('adding does not mark a show watched', async () => {
    await setOnWatchList(7, true);
    expect(await isWatched(7)).toBe(false);
});

test('an invalid id throws ShowError', async () => {
    for (const id of [0, -1, 1.5, Number.NaN]) {
        await expect(setOnWatchList(id, true)).rejects.toBeInstanceOf(ShowError);
    }
    expect(await listWatchList()).toEqual([]);
});

test('does not touch Settings', async () => {
    await saveSettings({ ...(await getSettings()), region: 'GB' });
    const db = await getDb();
    const before = await db.get('settings', 'current');
    await setOnWatchList(7, true);
    await setHidden(7, true);
    expect(await db.get('settings', 'current')).toEqual(before);
});

test('is stored under the watchlist key of the settings store', async () => {
    await setOnWatchList(7, true);
    const db = await getDb();
    const record = (await db.get('settings', WATCHLIST_KEY)) as { shows: Array<{ showId: number; addedAt: number }> };
    expect(record.shows.map((e) => e.showId)).toEqual([7]);
    expect(typeof record.shows[0].addedAt).toBe('number');
});
