// The watch list (#251): the shows someone is keeping up with, so This week can put them
// first. It's its own mark: it never changes Watched, Liked or a rating, and none of those
// change it. It and Not for me exclude each other. It stays on the device: it's never sent
// to the server and never counted in the usage counts.
import { readDb, writeTx, WATCHLIST_KEY, type WatchListEntry, type WatchListRecord } from './db';
import { checkId } from './shows';

export { WATCHLIST_KEY, type WatchListEntry, type WatchListRecord };

function entries(record: unknown): WatchListEntry[] {
    return (record as WatchListRecord | undefined)?.shows ?? [];
}

/** Each show on the watch list with when it was added, by show id. */
export async function listWatchListRecords(): Promise<WatchListEntry[]> {
    const shows = await readDb(() => [], async (db) => entries(await db.get('settings', WATCHLIST_KEY)));
    return [...shows].sort((a, b) => a.showId - b.showId);
}

/** The ids on the watch list, ascending. */
export async function listWatchList(): Promise<number[]> {
    return (await listWatchListRecords()).map((e) => e.showId);
}

export async function isOnWatchList(showId: number): Promise<boolean> {
    return (await listWatchListRecords()).some((e) => e.showId === showId);
}

/** Adds or removes a show. Adding clears Not for me; adding one already there keeps its `addedAt`. */
export async function setOnWatchList(showId: number, on: boolean): Promise<void> {
    checkId(showId);
    await writeTx(['settings', 'hidden'], async (tx) => {
        const settings = tx.objectStore('settings');
        const shows = entries(await settings.get(WATCHLIST_KEY));
        const has = shows.some((e) => e.showId === showId);
        if (on) {
            if (!has) await settings.put({ shows: [...shows, { showId, addedAt: Date.now() }] }, WATCHLIST_KEY);
            await tx.objectStore('hidden').delete(showId);
        } else if (has) {
            await settings.put({ shows: shows.filter((e) => e.showId !== showId) }, WATCHLIST_KEY);
        }
    });
}
