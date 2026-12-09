import { beforeEach, expect, it } from 'vitest';
import { setRating, setWatched } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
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
