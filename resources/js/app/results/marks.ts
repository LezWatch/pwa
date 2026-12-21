import { useEffect, useState } from 'react';
import { listRatings, listWatched, type RatingValue } from '../../store';
import { useReport } from '../errors';
import { FACES } from '../rating/faces';

/** The shows this device has watched and rated. Read on the device only; nothing is sent. */
export interface Marks {
    watched: ReadonlySet<number>;
    rated: ReadonlySet<number>;
    /** Rated Meh or lower: Hate, Dislike or Meh. What "Hide shows I rated Meh or lower" hides. */
    lowRated: ReadonlySet<number>;
    /** Each rated show's face and when it was given, for "Only shows I've rated" (#192). */
    ratings: ReadonlyMap<number, { value: RatingValue; ratedAt: number }>;
}

/** The highest rating that counts as low: the Meh face's. */
export const LOW_RATED_MAX: RatingValue = FACES.find((f) => f.word === 'Meh')!.value;

/** No marks: what the filters see while the device is still being read. Nothing is hidden. */
export const NO_MARKS: Marks = { watched: new Set(), rated: new Set(), lowRated: new Set(), ratings: new Map() };

export const WATCHED_LABEL = 'Watched';
export const WATCHED_RATED_LABEL = 'Watched and rated';

/** Reads both lists from the device. One read covers every card on the screen. */
export async function readMarks(): Promise<Marks> {
    const [watched, ratings] = await Promise.all([listWatched(), listRatings()]);
    return {
        watched: new Set(watched),
        rated: new Set(ratings.map((r) => r.showId)),
        lowRated: new Set(ratings.filter((r) => r.value <= LOW_RATED_MAX).map((r) => r.showId)),
        ratings: new Map(ratings.map((r) => [r.showId, { value: r.value, ratedAt: r.ratedAt }])),
    };
}

/**
 * The watched and rated lists, read once when the screen mounts. Home mounts again each time
 * the list is opened, Back from a show included, so a show marked or unmarked there is current.
 * null until the device has answered. If the read fails, it's reported and the lists come back empty.
 */
export function useMarks(): Marks | null {
    const report = useReport();
    const [marks, setMarks] = useState<Marks | null>(null);
    useEffect(() => {
        let live = true;
        readMarks().then(
            (m) => live && setMarks(m),
            (e) => {
                if (!live) return;
                report(e);
                // Nothing to mark or hide by, rather than a list held back for good.
                setMarks(NO_MARKS);
            },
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
