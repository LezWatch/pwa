// What Tonight offers. Worked out on this device from the cached catalogue and the person's own
// marks, so none of it is ever sent anywhere.
import type { Settings } from '../../store';
import { byName, filterShows, showServices, type Result } from '../results/filter';
import type { Marks } from '../results/marks';
import { prepareSimilar, rankSimilar, type SimilarHit } from '../similar/rank';
import type { Availability, Catalogue, Show } from '../types';

/** Seasons at which a show is a comfort rewatch even while it's still on. */
const LONG_RUNNING = 10;

/**
 * Shows that are new to this person: the list's filters and services, never a watched or liked
 * show. "Only shows I've rated" is ignored, as rated shows have all been watched.
 */
export function newCandidates(c: Catalogue, a: Availability, s: Settings, marks: Marks): Result[] {
    return filterShows(c, a, { ...s, ratedOnly: false }, marks).filter(
        ({ show }) => !marks.watched.has(show.id) && !marks.liked.has(show.id),
    );
}

/** Something new: the candidates most like the liked shows, closest first. */
export function newPicks(c: Catalogue, a: Availability, s: Settings, marks: Marks): { hit: SimilarHit; result: Result }[] {
    const candidates = new Map(newCandidates(c, a, s, marks).map((r) => [r.show.id, r]));
    return rankSimilar(prepareSimilar(c), marks.liked, { eligible: (show) => candidates.has(show.id) }).map((hit) => ({
        hit,
        result: candidates.get(hit.show.id)!,
    }));
}

/** What Something new shows with nothing liked yet. */
export function coldStartPicks(c: Catalogue, a: Availability, s: Settings, marks: Marks): Result[] {
    return newCandidates(c, a, s, marks).filter(({ show }) => show.we_love);
}

/** Ended by `year`, or long-running. */
function comforting(show: Show, year: number): boolean {
    const ended = !show.on_air && show.year_end !== null && show.year_end <= year;
    return ended || (show.seasons ?? 0) >= LONG_RUNNING;
}

/**
 * A comfort rewatch: watched and liked favourites. Only Not for me filters it, and streaming
 * doesn't: `services` may be empty. Highest rated first, unrated last, then newest, then name.
 */
export function rewatchShows(c: Catalogue, a: Availability, s: Settings, marks: Marks, year: number): Result[] {
    const value = (id: number) => marks.ratings.get(id)?.value ?? 0;
    const at = (id: number) => marks.ratings.get(id)?.ratedAt ?? marks.likedAt.get(id) ?? 0;
    return c.shows
        .filter((show) => marks.watched.has(show.id) && marks.liked.has(show.id) && !marks.hidden.has(show.id) && comforting(show, year))
        .sort(
            (x, y) => value(y.id) - value(x.id) || at(y.id) - at(x.id) || byName.compare(x.title, y.title) || x.id - y.id,
        )
        .map((show) => ({ show, services: showServices(show, a, s) }));
}

/** Surprise me draws from the same shows as Something new, similar or not. */
export function surprisePool(c: Catalogue, a: Availability, s: Settings, marks: Marks): Result[] {
    return newCandidates(c, a, s, marks);
}

/**
 * A random show from `pool` not yet in `shown`, whose last id is the one on screen. Once the pool
 * has been through, a new round starts, never with that same show unless it's the only one.
 * null for an empty pool.
 */
export function nextSurprise(
    pool: readonly number[],
    shown: readonly number[],
    random: () => number = Math.random,
): { id: number; shown: number[] } | null {
    if (pool.length === 0) return null;
    const seen = new Set(shown);
    let choices = pool.filter((id) => !seen.has(id));
    let history = shown;
    if (choices.length === 0) {
        const last = shown[shown.length - 1];
        choices = pool.length > 1 ? pool.filter((id) => id !== last) : [...pool];
        history = [];
    }
    const id = choices[Math.floor(random() * choices.length)];
    return { id, shown: [...history, id] };
}
