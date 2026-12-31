import { readDb, writeTx, WATCHLIST_KEY, type LikedRecord, type RatingRecord, type WatchListRecord } from './db';

export type RatingValue = 1 | 2 | 3 | 4 | 5;
export type Rating = { showId: number; value: RatingValue; ratedAt: number };

export class ShowError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ShowError';
    }
}

export function checkId(showId: number): void {
    if (!Number.isSafeInteger(showId) || showId <= 0) {
        throw new ShowError('Invalid show id.');
    }
}

function checkValue(value: number): void {
    if (!Number.isInteger(value) || value < 1 || value > 5) {
        throw new ShowError('A rating must be a whole number from 1 to 5.');
    }
}

export async function isWatched(showId: number): Promise<boolean> {
    return readDb(
        () => false,
        async (db) => (await db.get('watched', showId)) !== undefined,
    );
}

export async function listWatched(): Promise<number[]> {
    const keys = await readDb(() => [], (db) => db.getAllKeys('watched'));
    return keys.sort((a, b) => a - b);
}

export async function getRating(showId: number): Promise<RatingValue | null> {
    const record = await readDb(() => undefined, (db) => db.get('ratings', showId));
    return record?.value ?? null;
}

export async function listRatings(): Promise<Rating[]> {
    const all: RatingRecord[] = await readDb(() => [], (db) => db.getAll('ratings'));
    return all.sort((a, b) => a.showId - b.showId);
}

export async function isLiked(showId: number): Promise<boolean> {
    return readDb(
        () => false,
        async (db) => (await db.get('liked', showId)) !== undefined,
    );
}

export async function listLiked(): Promise<number[]> {
    const keys = await readDb(() => [], (db) => db.getAllKeys('liked'));
    return keys.sort((a, b) => a - b);
}

/** Each Liked mark with when it was made. */
export async function listLikedRecords(): Promise<LikedRecord[]> {
    const all: LikedRecord[] = await readDb(() => [], (db) => db.getAll('liked'));
    return all.sort((a, b) => a.showId - b.showId);
}

/** True if the show is marked Not for me. */
export async function isHidden(showId: number): Promise<boolean> {
    return readDb(
        () => false,
        async (db) => (await db.get('hidden', showId)) !== undefined,
    );
}

export async function listHidden(): Promise<number[]> {
    const keys = await readDb(() => [], (db) => db.getAllKeys('hidden'));
    return keys.sort((a, b) => a - b);
}

export async function setWatched(showId: number, watched: boolean): Promise<void> {
    checkId(showId);
    await writeTx(['watched', 'ratings', 'liked'], async (tx) => {
        if (watched) {
            if ((await tx.objectStore('watched').get(showId)) === undefined) {
                await tx.objectStore('watched').put({ showId, watchedAt: Date.now() });
            }
        } else {
            await tx.objectStore('watched').delete(showId);
            await tx.objectStore('ratings').delete(showId);
            await tx.objectStore('liked').delete(showId);
        }
    });
}

export async function setRating(showId: number, value: RatingValue): Promise<void> {
    checkId(showId);
    checkValue(value);
    await writeTx(['watched', 'ratings', 'liked'], async (tx) => {
        if ((await tx.objectStore('watched').get(showId)) === undefined) {
            throw new ShowError('Mark the show as watched before rating it.');
        }
        await tx.objectStore('ratings').put({ showId, value, ratedAt: Date.now() });
        // From now on the rating says whether the show is liked.
        await tx.objectStore('liked').delete(showId);
    });
}

/** Liking a show also marks it watched and clears Not for me. */
export async function setLiked(showId: number, liked: boolean): Promise<void> {
    checkId(showId);
    await writeTx(['watched', 'liked', 'hidden'], async (tx) => {
        if (!liked) {
            await tx.objectStore('liked').delete(showId);
            return;
        }
        if ((await tx.objectStore('watched').get(showId)) === undefined) {
            await tx.objectStore('watched').put({ showId, watchedAt: Date.now() });
        }
        if ((await tx.objectStore('liked').get(showId)) === undefined) {
            await tx.objectStore('liked').put({ showId, likedAt: Date.now() });
        }
        await tx.objectStore('hidden').delete(showId);
    });
}

/**
 * Sets or clears Not for me. Setting it clears Liked and takes the show off the watch list;
 * watched and the rating stay.
 */
export async function setHidden(showId: number, hidden: boolean): Promise<void> {
    checkId(showId);
    await writeTx(['liked', 'hidden', 'settings'], async (tx) => {
        if (!hidden) {
            await tx.objectStore('hidden').delete(showId);
            return;
        }
        if ((await tx.objectStore('hidden').get(showId)) === undefined) {
            await tx.objectStore('hidden').put({ showId, hiddenAt: Date.now() });
        }
        await tx.objectStore('liked').delete(showId);
        const list = (await tx.objectStore('settings').get(WATCHLIST_KEY)) as WatchListRecord | undefined;
        if (list?.shows.some((e) => e.showId === showId)) {
            await tx.objectStore('settings').put({ shows: list.shows.filter((e) => e.showId !== showId) }, WATCHLIST_KEY);
        }
    });
}
