import { beforeEach, expect, it } from 'vitest';
import { setHidden, setLiked, setRating, setWatched } from '../../store';
import { __resetForTests, closeDb, writeTx } from '../../store/db';
import { markLabel, readMarks, showMark } from './marks';

beforeEach(() => {
    closeDb();
    __resetForTests();
});

it('names the mark by what the device holds', () => {
    expect(markLabel(false, false)).toBeNull();
    expect(markLabel(true, false)).toBe('Watched');
    expect(markLabel(true, true)).toBe('Watched and rated');
    // The store never keeps a rating without a watch, but a rating alone still gets the mark.
    expect(markLabel(false, true)).toBe('Watched and rated');
});

it('reads both lists in one go, and gives no mark until they are read', async () => {
    await setWatched(7, true);
    await setWatched(9, true);
    await setRating(9, 4);
    const marks = await readMarks();
    expect([...marks.watched]).toEqual([7, 9]);
    expect([...marks.rated]).toEqual([9]);
    expect(showMark(marks, 7)).toBe('Watched');
    expect(showMark(marks, 9)).toBe('Watched and rated');
    expect(showMark(marks, 8)).toBeNull();
    expect(showMark(null, 9)).toBeNull();
});

it('readMarks gives effective liked', async () => {
    await setLiked(1, true);
    for (const [id, value] of [[2, 5], [3, 4], [4, 3], [5, 5]] as const) {
        await setWatched(id, true);
        await setRating(id, value);
    }
    // The store drops Liked on rating, so a stale record has to be put straight in.
    await writeTx(['liked'], async (tx) => {
        await tx.objectStore('liked').put({ showId: 4, likedAt: 1 });
    });
    await setHidden(5, true);

    const marks = await readMarks();
    expect([...marks.liked].sort()).toEqual([1, 2, 3]);
    expect([...marks.hidden]).toEqual([5]);
});

it('readMarks says when each stored Liked mark was made', async () => {
    await writeTx(['liked'], async (tx) => {
        await tx.objectStore('liked').put({ showId: 1, likedAt: 123 });
    });
    expect([...(await readMarks()).likedAt]).toEqual([[1, 123]]);
});
