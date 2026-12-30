import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings, type SortOrder } from '../../store';
import type { Availability, Catalogue, OfferType, Show } from '../types';
import { compareShows, filterShows, hasAddedDates, hiddenCount, listOrder, orderServices, passesFilters, regionKnown, showServices } from './filter';
import { NO_MARKS, type Marks } from './marks';

let nextId = 1;
function show(overrides: Partial<Show> = {}): Show {
    const id = overrides.id ?? nextId++;
    return {
        id,
        slug: `show-${id}`,
        title: `Show ${id}`,
        url: '',
        added: null,
        year_start: null,
        year_end: null,
        seasons: null,
        on_air: false,
        formats: [],
        countries: [],
        stations: [],
        genres: [],
        tropes: [],
        queer_death: false,
        trigger: null,
        star: null,
        we_love: false,
        lwtv_score: null,
        viewer_score: null,
        viewer_votes: null,
        tmdb_id: null,
        similar: [],
        ...overrides,
    };
}

function catalogue(shows: Show[], tropeIds: number[] = [101, 102], genreIds: number[] = [301, 302]): Catalogue {
    const tropes: Catalogue['terms']['tropes'] = {};
    for (const id of tropeIds) tropes[id] = { slug: `t${id}`, name: `Trope ${id}`, category: 'na' };
    const genres: Catalogue['terms']['genres'] = {};
    for (const id of genreIds) genres[id] = { slug: `g${id}`, name: `Genre ${id}` };
    return {
        schema_version: 1,
        generated_at: '',
        data_version: '',
        terms: { tropes, genres, formats: {}, countries: {}, stations: {} },
        shows,
        airing: [],
    };
}

type Offers = Partial<Record<OfferType, number[]>>;

function avail(shows: Record<number, Record<string, Offers>> = {}): Availability {
    return {
        schema_version: 1,
        generated_at: '',
        data_version: '',
        attribution: { text: '', url: '' },
        services: {
            netflix: { name: 'Netflix' },
            hulu: { name: 'Hulu' },
            max: { name: 'Max' },
            tubi: { name: 'Tubi' },
        },
        providers: {
            '8': { name: 'Netflix', service: 'netflix', logo: null },
            '1796': { name: 'Netflix basic with Ads', service: 'netflix', logo: null },
            '15': { name: 'Hulu', service: 'hulu', logo: null },
            '1899': { name: 'Max', service: 'max', logo: null },
            '73': { name: 'Tubi', service: 'tubi', logo: null },
            '99': { name: 'Orphan', service: null, logo: null },
        },
        regions: {
            US: { name: 'United States', services: ['hulu', 'netflix', 'max'] },
            GB: { name: 'United Kingdom', services: ['netflix'] },
        },
        shows: Object.fromEntries(Object.entries(shows)),
    };
}

function settings(overrides: Partial<Settings> = {}): Settings {
    return { ...defaultSettings(), region: 'US', services: ['netflix'], setupComplete: true, ...overrides };
}

const onNetflix = (id: number) => ({ [id]: { US: { flatrate: [8] } } });

describe('streaming', () => {
    it.each<OfferType>(['flatrate', 'free', 'ads'])('counts %s offers', (type) => {
        const s = show({ id: 1 });
        const a = avail({ 1: { US: { [type]: [8] } } });
        expect(showServices(s, a, settings())).toEqual(['netflix']);
    });

    it('does not count rent or buy alone', () => {
        const s = show({ id: 1 });
        const a = avail({ 1: { US: { rent: [8], buy: [8] } } });
        expect(showServices(s, a, settings())).toEqual([]);
    });

    it('ignores a provider on an unpicked service', () => {
        const s = show({ id: 1 });
        const a = avail({ 1: { US: { flatrate: [15] } } });
        expect(showServices(s, a, settings())).toEqual([]);
    });

    it("ignores another region's offers", () => {
        const s = show({ id: 1 });
        const a = avail({ 1: { GB: { flatrate: [8] } } });
        expect(showServices(s, a, settings())).toEqual([]);
    });

    it("counts any service with 'all'", () => {
        const s = show({ id: 1 });
        const a = avail({ 1: { US: { flatrate: [15, 8], free: [73] } } });
        expect(showServices(s, a, settings({ services: 'all' }))).toEqual(['hulu', 'netflix', 'tubi']);
    });

    it('skips unknown providers and providers with no service', () => {
        const s = show({ id: 1 });
        const a = avail({ 1: { US: { flatrate: [12345, 99] } } });
        expect(showServices(s, a, settings({ services: 'all' }))).toEqual([]);
    });

    it('treats a missing region as unknown, and finds nothing', () => {
        const a = avail(onNetflix(1));
        const c = catalogue([show({ id: 1 })]);
        expect(regionKnown(a, settings({ region: null }))).toBe(false);
        expect(regionKnown(a, settings({ region: 'ZZ' }))).toBe(false);
        expect(regionKnown(a, settings())).toBe(true);
        expect(filterShows(c, a, settings({ region: null }))).toEqual([]);
        expect(filterShows(c, a, settings({ region: 'ZZ' }))).toEqual([]);
    });
});

describe('tropes', () => {
    const c = catalogue([]);

    it('hides nothing with no choices', () => {
        expect(passesFilters(show({ tropes: [] }), settings({ tropes: {} }), c)).toBe(true);
    });

    it('needs at least one included trope', () => {
        const s = settings({ tropes: { 101: 'include', 102: 'include' } });
        expect(passesFilters(show({ tropes: [102] }), s, c)).toBe(true);
        expect(passesFilters(show({ tropes: [] }), s, c)).toBe(false);
    });

    it('hides an excluded trope even beside an included one', () => {
        const s = settings({ tropes: { 101: 'include', 102: 'exclude' } });
        expect(passesFilters(show({ tropes: [101, 102] }), s, c)).toBe(false);
    });

    it('ignores saved includes the catalogue no longer has', () => {
        const s = settings({ tropes: { 999: 'include' } });
        expect(passesFilters(show({ tropes: [] }), s, c)).toBe(true);
    });
});

describe('genres', () => {
    const c = catalogue([]);

    it('hides nothing with no choices', () => {
        expect(passesFilters(show({ genres: [301] }), settings({ genres: {} }), c)).toBe(true);
    });

    it('needs at least one included genre', () => {
        const s = settings({ genres: { 301: 'include', 302: 'include' } });
        expect(passesFilters(show({ genres: [302] }), s, c)).toBe(true);
        expect(passesFilters(show({ genres: [] }), s, c)).toBe(false);
    });

    it('hides an excluded genre on its own', () => {
        const s = settings({ genres: { 302: 'exclude' } });
        expect(passesFilters(show({ genres: [301] }), s, c)).toBe(true);
        expect(passesFilters(show({ genres: [301, 302] }), s, c)).toBe(false);
    });

    it('ignores saved genres the catalogue no longer has', () => {
        expect(passesFilters(show({ genres: [] }), settings({ genres: { 999: 'include' } }), c)).toBe(true);
        expect(passesFilters(show({ genres: [999] }), settings({ genres: { 999: 'exclude' } }), c)).toBe(true);
    });

    it('checks genres and tropes apart: a show must pass both', () => {
        const s = settings({ genres: { 301: 'include' }, tropes: { 101: 'include' } });
        expect(passesFilters(show({ genres: [301], tropes: [101] }), s, c)).toBe(true);
        expect(passesFilters(show({ genres: [301], tropes: [102] }), s, c)).toBe(false);
        expect(passesFilters(show({ genres: [302], tropes: [101] }), s, c)).toBe(false);
    });

    it('does not let a genre with the same id stand in for an included trope', () => {
        const s = settings({ tropes: { 101: 'include' } });
        expect(passesFilters(show({ genres: [101], tropes: [] }), s, c)).toBe(false);
    });
});

describe('queer death', () => {
    it('hides queer_death shows only when the switch is on', () => {
        const c = catalogue([]);
        const dead = show({ queer_death: true });
        expect(passesFilters(dead, settings({ hideQueerDeath: true }), c)).toBe(false);
        expect(passesFilters(dead, settings({ hideQueerDeath: false }), c)).toBe(true);
    });
});

describe('watched and rated', () => {
    const c = catalogue([]);
    // Show 1 is watched, 2 is rated Meh, 3 rated Like, 4 watched and rated Hate, 5 untouched.
    const marks: Marks = {
        ...NO_MARKS,
        watched: new Set([1, 4]),
        rated: new Set([2, 3, 4]),
        lowRated: new Set([2, 4]),
        ratings: new Map([
            [2, { value: 3, ratedAt: 200 }],
            [3, { value: 4, ratedAt: 300 }],
            [4, { value: 1, ratedAt: 100 }],
        ]),
    };
    const shown = (patch: Partial<Settings>, m: Marks = marks) =>
        [1, 2, 3, 4, 5].filter((id) => passesFilters(show({ id }), settings(patch), c, m));

    it('hides nothing by default', () => {
        expect(shown({})).toEqual([1, 2, 3, 4, 5]);
    });

    it("hides the shows I've watched", () => {
        expect(shown({ hideWatched: true })).toEqual([2, 3, 5]);
    });

    it('hides the shows I rated Meh or lower, and keeps the ones rated higher', () => {
        expect(shown({ hideLowRated: true })).toEqual([1, 3, 5]);
    });

    it('hides both when both are on', () => {
        expect(shown({ hideWatched: true, hideLowRated: true })).toEqual([3, 5]);
    });

    it('hides nothing for them without the lists', () => {
        expect(shown({ hideWatched: true, hideLowRated: true }, NO_MARKS)).toEqual([1, 2, 3, 4, 5]);
        expect(passesFilters(show({ id: 1 }), settings({ hideWatched: true }), c)).toBe(true);
    });

    it('filterShows uses the lists it is given', () => {
        const shows = [1, 2, 3].map((id) => show({ id }));
        const a = avail({ ...onNetflix(1), ...onNetflix(2), ...onNetflix(3) });
        const ids = filterShows(catalogue(shows), a, settings({ hideWatched: true, hideLowRated: true }), marks).map((r) => r.show.id);
        expect(ids).toEqual([3]);
    });
});

describe('trigger warnings', () => {
    const c = catalogue([]);
    const hidden = (level: Settings['triggers']) =>
        (['low', 'med', 'high'] as const).filter(
            (trigger) => !passesFilters(show({ trigger }), settings({ triggers: level }), c),
        );

    it('hides the right levels for each setting', () => {
        expect(hidden('show-all')).toEqual([]);
        expect(hidden('hide-high')).toEqual(['high']);
        expect(hidden('hide-med-high')).toEqual(['med', 'high']);
        expect(hidden('hide-any')).toEqual(['low', 'med', 'high']);
    });

    it('never hides a show with no trigger', () => {
        expect(passesFilters(show({ trigger: null }), settings({ triggers: 'hide-any' }), c)).toBe(true);
    });
});

describe('stars', () => {
    const c = catalogue([]);

    it('passes only the picked tiers with starsOnly', () => {
        const s = settings({ starsOnly: true, starTiers: ['gold'] });
        expect(passesFilters(show({ star: 'gold' }), s, c)).toBe(true);
        expect(passesFilters(show({ star: 'silver' }), s, c)).toBe(false);
        expect(passesFilters(show({ star: 'bronze' }), s, c)).toBe(false);
        expect(passesFilters(show({ star: null }), s, c)).toBe(false);
    });

    it('hides anti shows unless showAnti is on', () => {
        expect(passesFilters(show({ star: 'anti' }), settings({ showAnti: false }), c)).toBe(false);
    });

    it('shows anti shows with showAnti, whatever starsOnly says', () => {
        const anti = show({ star: 'anti' });
        expect(passesFilters(anti, settings({ showAnti: true, starsOnly: true }), c)).toBe(true);
        expect(passesFilters(anti, settings({ showAnti: true, starsOnly: false }), c)).toBe(true);
    });

    it('with starsOnly and no tiers passes only anti, and only when showAnti is on', () => {
        const base = { starsOnly: true, starTiers: [] as Settings['starTiers'] };
        expect(passesFilters(show({ star: 'anti' }), settings({ ...base, showAnti: true }), c)).toBe(true);
        expect(passesFilters(show({ star: 'anti' }), settings({ ...base, showAnti: false }), c)).toBe(false);
        expect(passesFilters(show({ star: 'gold' }), settings({ ...base, showAnti: true }), c)).toBe(false);
        expect(passesFilters(show({ star: null }), settings({ ...base, showAnti: true }), c)).toBe(false);
    });
});

describe('order of services', () => {
    it("follows the region's own order, then others by name", () => {
        const a = avail();
        // US order: hulu, netflix, max. tubi is not in it, nor is a second unlisted one.
        a.services.zed = { name: 'Aardvark' };
        expect(orderServices(['tubi', 'max', 'zed', 'netflix', 'hulu'], a, 'US')).toEqual([
            'hulu',
            'netflix',
            'max',
            'zed',
            'tubi',
        ]);
    });

    it('lists only picked services, once each', () => {
        const a = avail({ 1: { US: { flatrate: [8, 15], ads: [1796] } } });
        const r = filterShows(catalogue([show({ id: 1 })]), a, settings({ services: ['netflix'] }));
        expect(r.map((x) => x.services)).toEqual([['netflix']]);
    });
});

describe('filterShows', () => {
    it('keeps shows that stream and pass the filters, best score first', () => {
        const shows = [
            show({ id: 1, lwtv_score: 50 }),
            show({ id: 2, lwtv_score: 90 }),
            show({ id: 3, lwtv_score: 99, queer_death: true }),
            show({ id: 4, lwtv_score: 95 }),
        ];
        const a = avail({ ...onNetflix(1), ...onNetflix(2), ...onNetflix(3) });
        const r = filterShows(catalogue(shows), a, settings());
        expect(r.map((x) => x.show.id)).toEqual([2, 1]);
    });

    it('follows the sort setting', () => {
        const shows = [
            show({ id: 1, lwtv_score: 90, year_start: 2010 }),
            show({ id: 2, lwtv_score: 10, on_air: true, year_start: 2020 }),
            show({ id: 3, lwtv_score: 50, year_start: 2000 }),
        ];
        const a = avail({ ...onNetflix(1), ...onNetflix(2), ...onNetflix(3) });
        const ids = (sort: SortOrder) => filterShows(catalogue(shows), a, settings({ sort })).map((x) => x.show.id);
        expect(ids('on-air')).toEqual([2, 1, 3]);
        expect(ids('best')).toEqual([1, 3, 2]);
        expect(ids('newest')).toEqual([2, 1, 3]);
        expect(ids('oldest')).toEqual([3, 1, 2]);
    });

    it('sorts by date added once any show has one', () => {
        const shows = [
            show({ id: 1, lwtv_score: 90, added: '2021-05-01T00:00:00Z' }),
            show({ id: 2, lwtv_score: 10, added: '2024-03-18T14:02:11Z' }),
            show({ id: 3, lwtv_score: 50, added: null }),
        ];
        const a = avail({ ...onNetflix(1), ...onNetflix(2), ...onNetflix(3) });
        expect(filterShows(catalogue(shows), a, settings({ sort: 'recent' })).map((x) => x.show.id)).toEqual([2, 1, 3]);
    });

    it('falls back to the default order when "recently added" is saved but no show has a date', () => {
        const shows = [
            show({ id: 1, lwtv_score: 90 }),
            show({ id: 2, lwtv_score: 10, on_air: true }),
            show({ id: 3, lwtv_score: 50 }),
        ];
        const a = avail({ ...onNetflix(1), ...onNetflix(2), ...onNetflix(3) });
        const ids = (sort: SortOrder) => filterShows(catalogue(shows), a, settings({ sort })).map((x) => x.show.id);
        expect(ids('recent')).toEqual(ids(defaultSettings().sort));
        expect(ids('recent')).toEqual([2, 1, 3]);
    });
});

describe('listOrder', () => {
    const undated = () => catalogue([show(), show()]);
    const dated = () => catalogue([show(), show({ added: '2024-03-18T14:02:11Z' })]);

    it('hasAddedDates is true once at least one show has a date', () => {
        expect(hasAddedDates(undated())).toBe(false);
        expect(hasAddedDates(dated())).toBe(true);
        expect(hasAddedDates(catalogue([]))).toBe(false);
    });

    it('keeps "recently added" only when the catalogue has dates', () => {
        expect(listOrder('recent', dated())).toBe('recent');
        expect(listOrder('recent', undated())).toBe(defaultSettings().sort);
    });

    it('leaves every other order alone, dates or not', () => {
        for (const sort of ['best', 'on-air', 'newest', 'oldest'] as const) {
            expect(listOrder(sort, undated())).toBe(sort);
            expect(listOrder(sort, dated())).toBe(sort);
        }
    });
});

describe('compareShows', () => {
    const sorted = (shows: Show[], sort: SortOrder = 'best') =>
        [...shows].sort((x, y) => compareShows(x, y, sort)).map((s) => s.id);

    it('sorts by score, highest first', () => {
        expect(sorted([show({ id: 1, lwtv_score: 10 }), show({ id: 2, lwtv_score: 80 })])).toEqual([2, 1]);
    });

    it('puts a null score last', () => {
        expect(sorted([show({ id: 1, lwtv_score: null }), show({ id: 2, lwtv_score: 0 })])).toEqual([2, 1]);
    });

    it('breaks score ties by title, numerically', () => {
        const x = show({ id: 1, title: 'Show 10', lwtv_score: 5 });
        const y = show({ id: 2, title: 'Show 2', lwtv_score: 5 });
        expect(sorted([x, y])).toEqual([2, 1]);
    });

    it('breaks equal titles by id', () => {
        const x = show({ id: 9, title: 'Same', lwtv_score: 5 });
        const y = show({ id: 3, title: 'Same', lwtv_score: 5 });
        expect(sorted([x, y])).toEqual([3, 9]);
    });

    describe('on air first', () => {
        // Off air: 1 (90), 2 (no score). On air: 3 (10), 4 (no score), 5 and 6 tie on 50.
        const mixed = () => [
            show({ id: 1, lwtv_score: 90 }),
            show({ id: 2, lwtv_score: null }),
            show({ id: 3, lwtv_score: 10, on_air: true }),
            show({ id: 4, lwtv_score: null, on_air: true }),
            show({ id: 5, title: 'B', lwtv_score: 50, on_air: true }),
            show({ id: 6, title: 'A', lwtv_score: 50, on_air: true }),
        ];

        it('puts every on-air show first, keeping the usual order inside each group', () => {
            expect(sorted(mixed(), 'on-air')).toEqual([6, 5, 3, 4, 1, 2]);
        });

        it('is best match when off', () => {
            expect(sorted(mixed(), 'best')).toEqual([1, 6, 5, 3, 2, 4]);
        });

        it('is the usual order when every show is on air, or none is', () => {
            const on = mixed().filter((s) => s.on_air);
            const off = mixed().filter((s) => !s.on_air);
            expect(sorted(on, 'on-air')).toEqual(sorted(on, 'best'));
            expect(sorted(off, 'on-air')).toEqual(sorted(off, 'best'));
        });

        it('a lower-scored on-air show beats a higher-scored one off air, in both argument orders', () => {
            const hi = show({ id: 1, lwtv_score: 99 });
            const lo = show({ id: 2, lwtv_score: 1, on_air: true });
            expect(compareShows(lo, hi, 'on-air')).toBeLessThan(0);
            expect(compareShows(hi, lo, 'on-air')).toBeGreaterThan(0);
        });
    });

    describe('by year', () => {
        // 1 (2015, 40), 2 (2020), 3 (no year, 99), 4 (2015, 80), 5 (no year, 10), 6 (2001). On air doesn't count.
        const dated = () => [
            show({ id: 1, year_start: 2015, lwtv_score: 40 }),
            show({ id: 2, year_start: 2020, on_air: true }),
            show({ id: 3, year_start: null, lwtv_score: 99 }),
            show({ id: 4, year_start: 2015, lwtv_score: 80 }),
            show({ id: 5, year_start: null, lwtv_score: 10 }),
            show({ id: 6, year_start: 2001 }),
        ];

        it('newest first puts the latest first-season year first', () => {
            expect(sorted(dated(), 'newest')).toEqual([2, 4, 1, 6, 3, 5]);
        });

        it('oldest first puts the earliest first-season year first', () => {
            expect(sorted(dated(), 'oldest')).toEqual([6, 4, 1, 2, 3, 5]);
        });

        it('puts shows with no year last both ways, in both argument orders', () => {
            const none = show({ id: 1, year_start: null, lwtv_score: 99 });
            const old = show({ id: 2, year_start: 1950, lwtv_score: 1 });
            for (const sort of ['newest', 'oldest'] as const) {
                expect(compareShows(old, none, sort)).toBeLessThan(0);
                expect(compareShows(none, old, sort)).toBeGreaterThan(0);
            }
        });

        it('breaks a year tie by best match: score, then title, then id', () => {
            const a = show({ id: 3, title: 'Same', year_start: 2015, lwtv_score: 50 });
            const b = show({ id: 1, title: 'Same', year_start: 2015, lwtv_score: 50 });
            const c = show({ id: 2, title: 'Alpha', year_start: 2015, lwtv_score: 50 });
            const d = show({ id: 4, title: 'Zed', year_start: 2015, lwtv_score: 90 });
            expect(sorted([a, b, c, d], 'newest')).toEqual([4, 2, 1, 3]);
            expect(sorted([a, b, c, d], 'oldest')).toEqual([4, 2, 1, 3]);
        });
    });

    describe('recently added', () => {
        // 1 (2021, 40), 2 (2024, on air), 3 (no date, 99), 4 (2021 same moment as 1, 80), 5 (no date, 10), 6 (2019).
        const added = () => [
            show({ id: 1, added: '2021-06-01T12:00:00Z', lwtv_score: 40 }),
            show({ id: 2, added: '2024-03-18T14:02:11Z', on_air: true }),
            show({ id: 3, added: null, lwtv_score: 99 }),
            show({ id: 4, added: '2021-06-01T12:00:00Z', lwtv_score: 80 }),
            show({ id: 5, added: null, lwtv_score: 10 }),
            show({ id: 6, added: '2019-01-01T00:00:00Z' }),
        ];

        it('puts the newest added date first and no date last', () => {
            expect(sorted(added(), 'recent')).toEqual([2, 4, 1, 6, 3, 5]);
        });

        it('compares the moment, not the text, so +00:00 and fractions sort right', () => {
            const a = show({ id: 1, added: '2024-03-18T14:02:11+00:00' });
            const b = show({ id: 2, added: '2024-03-18T14:02:11.500Z' });
            const c = show({ id: 3, added: '2024-03-18T14:02:10Z' });
            expect(sorted([c, a, b], 'recent')).toEqual([2, 1, 3]);
        });

        it('puts shows with no date last, in both argument orders', () => {
            const none = show({ id: 1, added: null, lwtv_score: 99 });
            const old = show({ id: 2, added: '1999-01-01T00:00:00Z', lwtv_score: 1 });
            expect(compareShows(old, none, 'recent')).toBeLessThan(0);
            expect(compareShows(none, old, 'recent')).toBeGreaterThan(0);
        });

        it('breaks a tie by best match: score, then title, then id', () => {
            const when = '2022-02-02T02:02:02Z';
            const a = show({ id: 3, title: 'Same', added: when, lwtv_score: 50 });
            const b = show({ id: 1, title: 'Same', added: when, lwtv_score: 50 });
            const c = show({ id: 2, title: 'Alpha', added: when, lwtv_score: 50 });
            const d = show({ id: 4, title: 'Zed', added: when, lwtv_score: 90 });
            expect(sorted([a, b, c, d], 'recent')).toEqual([4, 2, 1, 3]);
        });

        it('ignores on air, like the year orders', () => {
            const on = show({ id: 1, on_air: true, added: '2020-01-01T00:00:00Z' });
            const off = show({ id: 2, on_air: false, added: '2023-01-01T00:00:00Z' });
            expect(sorted([on, off], 'recent')).toEqual([2, 1]);
        });
    });
});

describe('only shows I have rated (#192)', () => {
    const rated = (entries: Array<[number, number, number]>): Marks => ({
        ...NO_MARKS,
        rated: new Set(entries.map(([id]) => id)),
        ratings: new Map(entries.map(([id, value, ratedAt]) => [id, { value: value as 1 | 2 | 3 | 4 | 5, ratedAt }])),
    });

    it('lists every rated show, newest rating first, whatever the other filters say', () => {
        const shows = [
            show({ id: 1, title: 'Alpha', queer_death: true }),
            show({ id: 2, title: 'Bravo', trigger: 'high' }),
            show({ id: 3, title: 'Charlie' }),
            show({ id: 4, title: 'Delta', star: 'anti' }),
        ];
        // Only 3 streams on the person's services, and 3 is the one not rated.
        const a = avail(onNetflix(3));
        const s = settings({ ratedOnly: true, triggers: 'hide-high', hideLowRated: true, starsOnly: true, sort: 'best' });
        const r = filterShows(catalogue(shows), a, s, rated([[1, 1, 100], [2, 5, 300], [4, 3, 200]]));
        expect(r.map((x) => x.show.id)).toEqual([2, 4, 1]);
    });

    it('lists rated shows with no region chosen, and still names their services when they have one', () => {
        const shows = [show({ id: 1 }), show({ id: 2 })];
        const a = avail(onNetflix(1));
        const m = rated([[1, 4, 10], [2, 4, 20]]);
        expect(filterShows(catalogue(shows), a, settings({ ratedOnly: true, region: null }), m).map((x) => x.show.id)).toEqual([2, 1]);
        const withRegion = filterShows(catalogue(shows), a, settings({ ratedOnly: true }), m);
        expect(withRegion.map((x) => [x.show.id, x.services])).toEqual([[2, []], [1, ['netflix']]]);
    });

    it('breaks a tie on the rating time by title', () => {
        const shows = [show({ id: 1, title: 'Zulu' }), show({ id: 2, title: 'Alpha' })];
        const r = filterShows(catalogue(shows), avail(), settings({ ratedOnly: true }), rated([[1, 4, 50], [2, 4, 50]]));
        expect(r.map((x) => x.show.id)).toEqual([2, 1]);
    });

    it('skips ratings for shows the catalogue no longer has, and is empty with no ratings', () => {
        const shows = [show({ id: 1 })];
        expect(filterShows(catalogue(shows), avail(), settings({ ratedOnly: true }), rated([[1, 2, 1], [99, 5, 2]])).map((x) => x.show.id)).toEqual([1]);
        expect(filterShows(catalogue(shows), avail(onNetflix(1)), settings({ ratedOnly: true }), NO_MARKS)).toEqual([]);
    });

    it('leaves the usual list alone when it is off', () => {
        const shows = [show({ id: 1 }), show({ id: 2 })];
        const r = filterShows(catalogue(shows), avail(onNetflix(1)), settings(), rated([[2, 5, 1]]));
        expect(r.map((x) => x.show.id)).toEqual([1]);
    });
});

describe('Not for me', () => {
    const hide = (...ids: number[]): Marks => ({ ...NO_MARKS, hidden: new Set(ids) });
    const two = () => [show({ id: 1 }), show({ id: 2 })];
    const both = () => avail({ ...onNetflix(1), ...onNetflix(2) });

    it('filterShows leaves out hidden shows', () => {
        expect(filterShows(catalogue(two()), both(), settings(), hide(1)).map((r) => r.show.id)).toEqual([2]);
    });

    it('ratedShows keeps a hidden rated show', () => {
        const marks: Marks = { ...hide(1), ratings: new Map([[1, { value: 5, ratedAt: 1 }]]) };
        expect(filterShows(catalogue(two()), both(), settings({ ratedOnly: true }), marks).map((r) => r.show.id)).toEqual([1]);
    });

    it('hiddenCount counts only hidden shows that would otherwise pass', () => {
        // 1 passes; 2 is off the person's services; 3 has an excluded trope; 4 isn't hidden.
        const shows = [show({ id: 1 }), show({ id: 2 }), show({ id: 3, tropes: [101] }), show({ id: 4 })];
        const a = avail({ ...onNetflix(1), 2: { US: { flatrate: [15] } }, ...onNetflix(3), ...onNetflix(4) });
        const s = settings({ tropes: { 101: 'exclude' } });
        expect(hiddenCount(catalogue(shows), a, s, hide(1, 2, 3))).toBe(1);
    });

    it('hiddenCount is 0 with no region', () => {
        expect(hiddenCount(catalogue(two()), both(), settings({ region: null }), hide(1, 2))).toBe(0);
    });

    it('hiddenCount is 0 when ratedOnly', () => {
        expect(hiddenCount(catalogue(two()), both(), settings({ ratedOnly: true }), hide(1, 2))).toBe(0);
    });
});
