import { describe, expect, it } from 'vitest';
import { defaultSettings, type RatingValue, type Settings } from '../../store';
import { NO_MARKS, type Marks } from '../results/marks';
import { catalogue, show } from '../search/test-helpers';
import type { Availability, Show } from '../types';
import { coldStartPicks, newCandidates, newPicks, nextSurprise, rewatchShows, surprisePool } from './picks';

const settings: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: ['netflix'] };

/** Every show in `on` streams on Netflix in the US; the rest stream nowhere. */
function availability(on: Show[]): Availability {
    return {
        schema_version: 1,
        generated_at: '',
        data_version: '',
        attribution: { text: '', url: '' },
        services: { netflix: { name: 'Netflix' } },
        providers: { 1: { name: 'Netflix', service: 'netflix', logo: null } },
        regions: { US: { name: 'United States', services: ['netflix'] } },
        shows: Object.fromEntries(on.map((s) => [s.id, { US: { flatrate: [1] } }])),
    };
}

const marks = (p: Partial<Marks>): Marks => ({ ...NO_MARKS, ...p });
const ids = (results: { show: Show }[]) => results.map((r) => r.show.id);
const rating = (value: RatingValue, ratedAt: number) => ({ value, ratedAt });

describe('newCandidates', () => {
    const watched = show('Watched');
    const hidden = show('Hidden');
    const liked = show('Liked');
    const away = show('Away');
    const fresh = show('Fresh');
    const c = catalogue([watched, hidden, liked, away, fresh]);
    const a = availability([watched, hidden, liked, fresh]);
    const m = marks({ watched: new Set([watched.id]), hidden: new Set([hidden.id]), liked: new Set([liked.id]) });

    it('leaves out watched, Not for me, liked and unavailable shows, even with hideWatched off', () => {
        expect(ids(newCandidates(c, a, { ...settings, hideWatched: false }, m))).toEqual([fresh.id]);
    });

    it('ignores ratedOnly', () => {
        expect(ids(newCandidates(c, a, { ...settings, ratedOnly: true }, m))).toEqual([fresh.id]);
    });

    it('is the surprise pool, which never holds a hidden show', () => {
        const pool = ids(surprisePool(c, a, { ...settings, ratedOnly: true }, m));
        expect(pool).toEqual([fresh.id]);
        expect(pool).not.toContain(hidden.id);
    });
});

describe('newPicks', () => {
    const seed = show('Seed', { genres: [1] });
    const near = show('Near', { genres: [1] });
    const nearWatched = show('Near watched', { genres: [1] });
    const nearAway = show('Near away', { genres: [1] });
    const far = show('Far', { genres: [2] });
    const c = catalogue([seed, near, nearWatched, nearAway, far], { genres: { 1: 'Drama', 2: 'Comedy' } });
    const a = availability([seed, near, nearWatched, far]);

    it('returns a liked show\'s neighbour, saying why, with its services', () => {
        const picks = newPicks(c, a, settings, marks({ liked: new Set([seed.id]), watched: new Set([nearWatched.id]) }));
        expect(picks.map((p) => p.hit.show.id)).toEqual([near.id]);
        expect(picks[0].hit.because).toBe(seed.id);
        expect(picks[0].result).toEqual({ show: near, services: ['netflix'] });
    });

    it('is empty with nothing liked', () => {
        expect(newPicks(c, a, settings, NO_MARKS)).toEqual([]);
    });
});

describe('coldStartPicks', () => {
    it('keeps only Shows We Love candidates, in list order', () => {
        const low = show('Low', { we_love: true, lwtv_score: 10 });
        const high = show('High', { we_love: true, lwtv_score: 90 });
        const plain = show('Plain', { lwtv_score: 99 });
        const seen = show('Seen', { we_love: true });
        const all = [low, high, plain, seen];
        const got = coldStartPicks(catalogue(all), availability(all), settings, marks({ watched: new Set([seen.id]) }));
        expect(ids(got)).toEqual([high.id, low.id]);
    });
});

describe('rewatchShows', () => {
    const rewatch = (shows: Show[], m: Partial<Marks> = {}, on: Show[] = shows) => {
        const all = new Set(shows.map((s) => s.id));
        return rewatchShows(catalogue(shows), availability(on), settings, marks({ watched: all, liked: all, ...m }), 2026);
    };
    const ended = (title: string) => show(title, { on_air: false, year_end: 2021 });

    it('includes ended and long-running shows only', () => {
        const done = ended('Done');
        const thisYear = show('This year', { year_end: 2026 });
        const long = show('Long', { on_air: true, seasons: 22 });
        const ten = show('Ten', { on_air: true, seasons: 10 });
        const short = show('Short', { on_air: true, seasons: 3 });
        const later = show('Later', { on_air: false, year_end: 2027 });
        const unknown = show('Unknown', { on_air: false });
        const got = ids(rewatch([done, thisYear, long, ten, short, later, unknown]));
        expect(got.sort()).toEqual([done.id, thisYear.id, long.id, ten.id].sort());
    });

    it('needs both watched and liked, and leaves out Not for me', () => {
        const unliked = ended('Unliked');
        const unwatched = ended('Unwatched');
        const hidden = ended('Hidden');
        const got = rewatch([unliked, unwatched, hidden], {
            watched: new Set([unliked.id, hidden.id]),
            liked: new Set([unwatched.id, hidden.id]),
            hidden: new Set([hidden.id]),
        });
        expect(got).toEqual([]);
    });

    it('keeps a show that is not on the person\'s services, with none listed', () => {
        const away = ended('Away');
        expect(rewatch([away], {}, [])).toEqual([{ show: away, services: [] }]);
        expect(rewatch([away])[0].services).toEqual(['netflix']);
    });

    it('orders Love, Like, then unrated; newest first; then name', () => {
        const loveOld = ended('Love old');
        const loveNew = ended('Love new');
        const like = ended('Like');
        const likedNew = ended('Unrated new');
        const beta = ended('Beta');
        const alpha = ended('Alpha');
        const got = rewatch([beta, likedNew, like, loveOld, alpha, loveNew], {
            ratings: new Map([
                [loveOld.id, rating(5, 1)],
                [loveNew.id, rating(5, 2)],
                [like.id, rating(4, 100)],
            ]),
            likedAt: new Map([
                [likedNew.id, 500],
                [alpha.id, 3],
                [beta.id, 3],
            ]),
        });
        expect(ids(got)).toEqual([loveNew.id, loveOld.id, like.id, likedNew.id, alpha.id, beta.id]);
    });
});

describe('nextSurprise', () => {
    it('gives null for an empty pool', () => {
        expect(nextSurprise([], [])).toBeNull();
    });

    it('repeats the only show there is', () => {
        expect(nextSurprise([1], [1])).toEqual({ id: 1, shown: [1] });
    });

    it('picks what has not been shown', () => {
        expect(nextSurprise([1, 2, 3], [1, 2])).toEqual({ id: 3, shown: [1, 2, 3] });
    });

    it('picks evenly across what is left', () => {
        expect([0, 0.5, 0.99].map((r) => nextSurprise([1, 2, 3], [], () => r)!.id)).toEqual([1, 2, 3]);
    });

    it('starts a new round without repeating the last pick', () => {
        for (const r of [0, 0.5, 0.99]) {
            const next = nextSurprise([1, 2, 3], [1, 2, 3], () => r)!;
            expect(next.id).not.toBe(3);
            expect(next.shown).toEqual([next.id]);
        }
    });
});
