import { useEffect, useState } from 'react';
import { listHidden, listLikedRecords, listRatings, listWatchList, listWatched, type RatingValue } from '../../store';
import { useReport } from '../errors';
import { FACES } from '../rating/faces';

/** The shows this device has watched, rated, liked, watch-listed and marked Not for me. Read on the device only; nothing is sent. */
export interface Marks {
    watched: ReadonlySet<number>;
    rated: ReadonlySet<number>;
    /** Rated Meh or lower: Hate, Dislike or Meh. What "Hide shows I rated Meh or lower" hides. */
    lowRated: ReadonlySet<number>;
    /** Each rated show's face and when it was given, for "Only shows I've rated" (#192). */
    ratings: ReadonlyMap<number, { value: RatingValue; ratedAt: number }>;
    /** Rated Like or Love, or marked Liked and not rated. Never a Not-for-me show. */
    liked: ReadonlySet<number>;
    /** When each stored Liked mark was made. A rated show's time is in `ratings`. */
    likedAt: ReadonlyMap<number, number>;
    /** Marked Not for me. The list always leaves these out. */
    hidden: ReadonlySet<number>;
    /** On the watch list: the shows this person is keeping up with. Never a Not-for-me show. */
    watchList: ReadonlySet<number>;
}

/** The highest rating that counts as low: the Meh face's. */
export const LOW_RATED_MAX: RatingValue = FACES.find((f) => f.word === 'Meh')!.value;

/** The lowest rating that counts as liked: the Like face's. */
export const LIKED_MIN: RatingValue = FACES.find((f) => f.word === 'Like')!.value;

/** No marks: what the filters see while the device is still being read. Nothing is hidden. */
export const NO_MARKS: Marks = {
    watched: new Set(),
    rated: new Set(),
    lowRated: new Set(),
    ratings: new Map(),
    liked: new Set(),
    likedAt: new Map(),
    hidden: new Set(),
    watchList: new Set(),
};

export const WATCHED_LABEL = 'Watched';
export const WATCHED_RATED_LABEL = 'Watched and rated';

/** Reads every list from the device. One read covers every card on the screen. */
export async function readMarks(): Promise<Marks> {
    const [watched, ratings, storedLiked, hiddenIds, watchList] = await Promise.all([
        listWatched(),
        listRatings(),
        listLikedRecords(),
        listHidden(),
        listWatchList(),
    ]);
    const rated = new Set(ratings.map((r) => r.showId));
    const hidden = new Set(hiddenIds);
    // A rating, once there is one, decides; a stored Liked mark only speaks for an unrated show.
    const liked = [...ratings.filter((r) => r.value >= LIKED_MIN).map((r) => r.showId), ...storedLiked.map((r) => r.showId).filter((id) => !rated.has(id))];
    return {
        watched: new Set(watched),
        rated,
        lowRated: new Set(ratings.filter((r) => r.value <= LOW_RATED_MAX).map((r) => r.showId)),
        ratings: new Map(ratings.map((r) => [r.showId, { value: r.value, ratedAt: r.ratedAt }])),
        liked: new Set(liked.filter((id) => !hidden.has(id))),
        likedAt: new Map(storedLiked.map((r) => [r.showId, r.likedAt])),
        hidden,
        // The store keeps the two apart; this holds even if a record was written some other way.
        watchList: new Set(watchList.filter((id) => !hidden.has(id))),
    };
}

/**
 * The device's marks, read once when the screen mounts. Home mounts again each time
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
