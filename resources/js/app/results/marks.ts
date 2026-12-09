import { useEffect, useState } from 'react';
import { listRatings, listWatched } from '../../store';
import { useReport } from '../errors';

/** The shows this device has watched and rated. Read on the device only; nothing is sent. */
export interface Marks {
    watched: ReadonlySet<number>;
    rated: ReadonlySet<number>;
}

export const WATCHED_LABEL = 'Watched';
export const WATCHED_RATED_LABEL = 'Watched and rated';

/** Reads both lists from the device. One read covers every card on the screen. */
export async function readMarks(): Promise<Marks> {
    const [watched, ratings] = await Promise.all([listWatched(), listRatings()]);
    return { watched: new Set(watched), rated: new Set(ratings.map((r) => r.showId)) };
}

/**
 * The watched and rated lists, read once when the screen mounts. Home mounts again each time
 * the list is opened, Back from a show included, so a show marked or unmarked there is current.
 * null until the device has answered.
 */
export function useMarks(): Marks | null {
    const report = useReport();
    const [marks, setMarks] = useState<Marks | null>(null);
    useEffect(() => {
        let live = true;
        readMarks().then(
            (m) => live && setMarks(m),
            (e) => live && report(e),
        );
        return () => {
            live = false;
        };
    }, [report]);
    return marks;
}

/**
 * The green check's name for screen readers, or null for no mark. Rating needs a watch first,
 * so one mark covers both; the name says which. A rating alone still gets the mark.
 */
export function markLabel(watched: boolean, rated: boolean): string | null {
    if (!watched && !rated) return null;
    return rated ? WATCHED_RATED_LABEL : WATCHED_LABEL;
}

/** markLabel for one show, from the lists. No mark while they're still being read. */
export function showMark(marks: Marks | null, id: number): string | null {
    if (!marks) return null;
    return markLabel(marks.watched.has(id), marks.rated.has(id));
}
