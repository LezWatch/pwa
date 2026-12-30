import { describe, expect, it } from 'vitest';
import { catalogue, show } from '../search/test-helpers';
import type { Show, TropeCategory } from '../types';
import { prepareSimilar, rankSimilar, WEIGHTS } from './rank';

const GENRES = { 1: 'Drama', 2: 'Comedy', 3: 'Crime' };
const TROPES = { 11: 'Vampires', 12: 'Coming out', 13: 'Law enforcement' };
const YEAR = 2026;

const rank = (shows: Show[], seeds: number[], opts: Parameters<typeof rankSimilar>[2] = {}) =>
    rankSimilar(prepareSimilar(catalogue(shows, { genres: GENRES, tropes: TROPES })), seeds, { year: YEAR, ...opts });
const titles = (hits: ReturnType<typeof rankSimilar>) => hits.map((h) => h.show.title);

describe('rankSimilar', () => {
    it('counts a pick in both directions', () => {
        const b = show('B');
        const a = show('A', { similar: [b.id] });
        const c = show('C', { similar: [a.id] });
        const hits = rank([a, b, c], [a.id]);
        expect(hits.map((h) => [h.show.title, h.picked])).toEqual([
            ['B', true],
            ['C', true],
        ]);
    });

    it('ranks a pick above any tag-only hit', () => {
        const b = show('B');
        const a = show('A', { genres: [1, 2], tropes: [11], similar: [b.id] });
        const d = show('D', { genres: [1, 2], tropes: [11] });
        const hits = rank([a, b, d], [a.id]);
        expect(titles(hits)).toEqual(['B', 'D']);
        expect(hits[0].shared).toEqual([]);
        expect(hits[1].picked).toBe(false);
    });

    it('weighs a shared genre above a shared trope', () => {
        const a = show('A', { genres: [1], tropes: [11], year_start: 2010, year_end: 2012 });
        const y = show('Y', { tropes: [11], year_start: 2010, year_end: 2012 });
        const x = show('X', { genres: [1], year_start: 2010, year_end: 2012 });
        expect(titles(rank([a, x, y], [a.id]))).toEqual(['X', 'Y']);
    });

    it('weighs era above network', () => {
        const a = show('A', { genres: [1], stations: [7], year_start: 2010, year_end: 2012 });
        const net = show('Net', { genres: [1], stations: [7], year_start: 1985, year_end: 1987 });
        const era = show('Era', { genres: [1], stations: [8], year_start: 2011, year_end: 2013 });
        expect(titles(rank([a, net, era], [a.id]))).toEqual(['Era', 'Net']);
    });

    it('lets era fade with distance', () => {
        const a = show('A', { genres: [1], year_start: 2010, year_end: 2012 });
        const far = show('Far', { genres: [1], year_start: 1990, year_end: 1995 });
        const near = show('Near', { genres: [1], year_start: 2015, year_end: 2016 });
        const overlap = show('Overlap', { genres: [1], year_start: 2012, year_end: 2014 });
        expect(titles(rank([a, far, near, overlap], [a.id]))).toEqual(['Overlap', 'Near', 'Far']);
    });

    it('runs an on-air show to this year, and a show with no end and not on air for one year', () => {
        const a = show('A', { genres: [1], year_start: 2024, year_end: 2025 });
        const onAir = show('On air', { genres: [1], year_start: 2010, year_end: null, on_air: true });
        const once = show('Once', { genres: [1], year_start: 2010, year_end: null, on_air: false });
        const hits = rank([a, onAir, once], [a.id]);
        expect(titles(hits)).toEqual(['On air', 'Once']);
        expect(hits[0].score).toBeGreaterThan(hits[1].score);
    });

    it('never counts era, network, format or country alone', () => {
        const a = show('A', { genres: [1], stations: [7], formats: [4], countries: [5], year_start: 2010, year_end: 2012 });
        const b = show('B', { genres: [2], stations: [7], formats: [4], countries: [5], year_start: 2010, year_end: 2012 });
        expect(rank([a, b], [a.id])).toEqual([]);
    });

    it('adds up the scores over several seeds, and never lists a seed', () => {
        const s1 = show('S1', { genres: [1] });
        const s2 = show('S2', { genres: [1, 3] });
        const w = show('W', { genres: [3] });
        const z = show('Z', { genres: [1] });
        const hits = rank([s1, s2, w, z], [s1.id, s2.id]);
        expect(titles(hits)).toEqual(['Z', 'W']);
    });

    it('names the seed that scored highest as because, a picked seed first', () => {
        const c = show('C', { genres: [1] });
        const close = show('Close', { genres: [1, 2], tropes: [11, 12] });
        const picker = show('Picker', { similar: [c.id], genres: [1] });
        const hit = rank([close, picker, c], [close.id, picker.id]).find((h) => h.show.id === c.id)!;
        expect(hit.because).toBe(picker.id);

        const t1 = show('T1', { genres: [1] });
        const t2 = show('T2', { genres: [1] });
        const d = show('D', { genres: [1] });
        expect(rank([t2, t1, d], [t2.id, t1.id]).find((h) => h.show.id === d.id)!.because).toBe(Math.min(t1.id, t2.id));
    });

    it('applies eligible to candidates, not to seeds', () => {
        const a = show('A', { genres: [1] });
        const b = show('B', { genres: [1] });
        const c = show('C', { genres: [1] });
        expect(titles(rank([a, b, c], [a.id], { eligible: (s) => s.id !== b.id && s.id !== a.id }))).toEqual(['C']);
    });

    it('names at most two shared terms: most shared first, genres before tropes, then by name', () => {
        const s1 = show('S1', { genres: [1, 2, 3], tropes: [12, 13, 999] });
        const s2 = show('S2', { genres: [3], tropes: [13] });
        const c = show('C', { genres: [1, 2, 3, 999], tropes: [12, 13, 999] });
        const hit = rank([s1, s2, c], [s1.id, s2.id])[0];
        expect(hit.shared).toEqual(['Crime', 'Law enforcement']);

        const one = rank([s1, c], [s1.id])[0];
        expect(one.shared).toEqual(['Comedy', 'Crime']);
    });

    it('breaks ties by LWTV score (unknown last), then name, then id', () => {
        const a = show('A', { genres: [1] });
        const low = show('Alpha', { genres: [1], lwtv_score: 40 });
        const none = show('Aardvark', { genres: [1], lwtv_score: null });
        const high = show('Zed', { genres: [1], lwtv_score: 90 });
        const twin1 = show('Twin', { genres: [1], lwtv_score: null });
        const twin2 = show('twin', { genres: [1], lwtv_score: null });
        expect(rank([a, low, none, high, twin2, twin1], [a.id]).map((h) => h.show.id)).toEqual([
            high.id,
            low.id,
            none.id,
            Math.min(twin1.id, twin2.id),
            Math.max(twin1.id, twin2.id),
        ]);
    });

    it('ignores unknown seeds, and a show that picks itself or an unknown id', () => {
        const a = show('A', { genres: [1] });
        a.similar = [a.id, 999];
        const b = show('B', { genres: [1] });
        expect(rank([a, b], [999])).toEqual([]);
        expect(rank([a, b], [])).toEqual([]);
        expect(titles(rank([a, b], [a.id]))).toEqual(['B']);
        expect(titles(rank([a, b], [b.id]))).toEqual(['A']);
    });
});

describe('trope categories', () => {
    // Categories come from LezWatch.TV's show score (terms.tropes[id].category); editors set them.
    const HAPPY = 21;
    const BAITING = 22;
    const OF_THE_WEEK = 23;
    const NONE = 24;
    const EXTRA: Record<number, { name: string; slug: string; category: TropeCategory }> = {
        [HAPPY]: { name: 'Happy Ending', slug: 'happy-ending', category: 'good' },
        [BAITING]: { name: 'Queerbaiting', slug: 'queerbaiting', category: 'bad' },
        [OF_THE_WEEK]: { name: 'Queer of the Week', slug: 'queer-of-the-week', category: 'ploy' },
        [NONE]: { name: 'None!', slug: 'none', category: 'na' },
    };
    const rankWith = (shows: Show[], seeds: number[]) => {
        const names = Object.fromEntries(Object.entries(EXTRA).map(([id, t]) => [id, t.name]));
        const c = catalogue(shows, { genres: GENRES, tropes: { ...TROPES, ...names } });
        for (const [id, t] of Object.entries(EXTRA)) Object.assign(c.terms.tropes[id], { slug: t.slug, category: t.category });
        return rankSimilar(prepareSimilar(c), seeds, { year: YEAR });
    };

    it('weighs a shared good trope above any other shared trope', () => {
        const a = show('A', { genres: [1], tropes: [11, HAPPY] });
        const other = show('Other', { genres: [1], tropes: [11] });
        const happy = show('With a happy ending', { genres: [1], tropes: [HAPPY] });
        expect(titles(rankWith([a, other, happy], [a.id]))).toEqual(['With a happy ending', 'Other']);
        expect(WEIGHTS.goodTrope).toBeGreaterThan(WEIGHTS.trope);
        expect(WEIGHTS.goodTrope).toBeLessThan(WEIGHTS.genre);
    });

    for (const [label, weak] of [
        ['bad', BAITING],
        ['ploy', OF_THE_WEEK],
    ] as const) {
        it(`counts a ${label} trope for less than any other shared trope, but still counts`, () => {
            const a = show('A', { genres: [1], tropes: [11, weak] });
            const weakShow = show('Weak', { genres: [1], tropes: [weak] });
            const other = show('Other', { genres: [1], tropes: [11] });
            const plain = show('Plain', { genres: [1] });
            const hits = rankWith([a, weakShow, other, plain], [a.id]);
            expect(titles(hits)).toEqual(['Other', 'Weak', 'Plain']);
            expect(hits[1].score - hits[2].score).toBe(WEIGHTS.weakTrope);
        });

        it(`never makes a show "like this" on a ${label} trope alone`, () => {
            const a = show('A', { genres: [1], tropes: [weak] });
            const b = show('B', { genres: [2], tropes: [weak] });
            expect(rankWith([a, b], [a.id])).toEqual([]);
        });

        it(`names a ${label} trope last in the shared list`, () => {
            const s1 = show('S1', { genres: [1], tropes: [weak] });
            const s2 = show('S2', { genres: [1], tropes: [weak, 12] });
            const c = show('C', { genres: [1], tropes: [weak, 12] });
            expect(rankWith([s1, s2, c], [s1.id, s2.id])[0].shared).toEqual(['Drama', 'Coming out']);
        });
    }

    it('names a good trope before another trope shared as often', () => {
        const a = show('A', { genres: [1], tropes: [12, HAPPY] });
        const c = show('C', { genres: [2], tropes: [12, HAPPY] });
        expect(rankWith([a, c], [a.id])[0].shared).toEqual(['Happy Ending', 'Coming out']);
    });

    it('never counts or names "None!", the trope for a show with no tropes', () => {
        const a = show('A', { genres: [1], tropes: [NONE] });
        const none = show('None too', { genres: [2], tropes: [NONE] });
        expect(rankWith([a, none], [a.id])).toEqual([]);

        const withGenre = show('Also none', { genres: [1], tropes: [NONE] });
        const plain = show('Plain', { genres: [1] });
        const [first, second] = rankWith([a, withGenre, plain], [a.id]);
        expect(first.score).toBe(second.score);
        expect(first.shared).toEqual(['Drama']);
    });

    it('follows the category, not the slug: the death trope weighs what its category says', () => {
        const a = show('A', { genres: [1], tropes: [11] });
        const b = show('B', { genres: [2], tropes: [11] });
        const c = catalogue([a, b], { genres: GENRES, tropes: TROPES });
        c.terms.tropes['11'] = { slug: 'dead-queers', name: 'Bury Your Queers', category: 'na' };
        expect(titles(rankSimilar(prepareSimilar(c), [a.id], { year: YEAR }))).toEqual(['B']);

        const bad = structuredClone(c);
        bad.terms.tropes['11'].category = 'bad';
        expect(rankSimilar(prepareSimilar(bad), [a.id], { year: YEAR })).toEqual([]);
    });
});

describe('prepareSimilar', () => {
    it('is memoized per catalogue object', () => {
        const c = catalogue([show('A')]);
        expect(prepareSimilar(c)).toBe(prepareSimilar(c));
        expect(prepareSimilar(structuredClone(c))).not.toBe(prepareSimilar(c));
    });
});
