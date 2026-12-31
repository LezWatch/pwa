import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings } from '../../store';
import type { Availability, Catalogue, OfferType, Show } from '../types';
import { NO_MARKS, type Marks } from './marks';
import { nothingMatches, TRIGGER_LADDER, UNHIDE_LOW_RATED, UNHIDE_WATCHED, type Empty } from './suggest';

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

function catalogue(shows: Show[], tropeIds: number[] = [101, 102, 103]): Catalogue {
    const tropes: Catalogue['terms']['tropes'] = {};
    for (const id of tropeIds) tropes[id] = { slug: `t${id}`, name: `Trope ${id}`, category: 'na' };
    const genres: Catalogue['terms']['genres'] = {};
    for (const id of [201, 202, 203]) genres[id] = { slug: `g${id}`, name: `Genre ${id}` };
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
        services: { netflix: { name: 'Netflix' }, hulu: { name: 'Hulu' } },
        providers: {
            '8': { name: 'Netflix', service: 'netflix', logo: null },
            '15': { name: 'Hulu', service: 'hulu', logo: null },
        },
        regions: { US: { name: 'United States', services: ['hulu', 'netflix'] } },
        shows,
    };
}

function settings(overrides: Partial<Settings> = {}): Settings {
    return { ...defaultSettings(), region: 'US', services: ['netflix'], setupComplete: true, ...overrides };
}

const onNetflix = (id: number) => ({ [id]: { US: { flatrate: [8] } } });
const onHulu = (id: number) => ({ [id]: { US: { flatrate: [15] } } });

/** Safety filters are never loosened by a suggestion. */
function expectSafe(empty: Empty) {
    expect(empty.suggestions.length).toBeLessThanOrEqual(3);
    for (const s of empty.suggestions) {
        expect(s.added).toBeGreaterThan(0);
        if (s.kind === 'patch') {
            expect(s.patch).not.toHaveProperty('hideQueerDeath');
            expect(s.patch).not.toHaveProperty('showAnti');
        }
    }
}

function run(shows: Show[], a: Availability, s: Settings, tropeIds?: number[], marks?: Marks): Empty {
    const empty = nothingMatches(catalogue(shows, tropeIds), a, s, marks);
    expectSafe(empty);
    return empty;
}

const labels = (e: Empty) => e.suggestions.map((s) => s.label);

describe('TRIGGER_LADDER', () => {
    it('runs from strictest to loosest', () => {
        expect(TRIGGER_LADDER).toEqual(['hide-any', 'hide-med-high', 'hide-high', 'show-all']);
    });
});

describe('services suggestion', () => {
    it('is offered when other services would add shows', () => {
        const e = run([show({ id: 1 }), show({ id: 2 })], avail({ ...onHulu(1), ...onHulu(2) }), settings());
        expect(e.suggestions).toEqual([{ kind: 'services', label: 'Add more streaming services', added: 2 }]);
    });

    it('is not offered when services is all', () => {
        const e = run([show({ id: 1, trigger: 'high' })], avail(onNetflix(1)), settings({ services: 'all', triggers: 'hide-high' }));
        expect(labels(e)).not.toContain('Add more streaming services');
    });

    it('is not offered when other services add nothing', () => {
        const e = run([show({ id: 1, trigger: 'high' })], avail(onHulu(1)), settings({ triggers: 'hide-high' }));
        expect(labels(e)).toEqual([]);
    });
});

describe('trigger suggestion', () => {
    it('steps to the next level when it adds shows', () => {
        const e = run([show({ id: 1, trigger: 'low' })], avail(onNetflix(1)), settings({ triggers: 'hide-any' }));
        expect(e.suggestions[0]).toEqual({
            kind: 'patch',
            label: 'Hide only Medium and High warnings',
            patch: { triggers: 'hide-med-high' },
            added: 1,
        });
    });

    it('jumps from hide-any straight to hide-high when hide-med-high adds nothing', () => {
        const e = run([show({ id: 1, trigger: 'med' }), show({ id: 2, trigger: 'med' })], avail({ ...onNetflix(1), ...onNetflix(2) }), settings({ triggers: 'hide-any' }));
        expect(e.suggestions).toEqual([
            { kind: 'patch', label: 'Hide only High warnings', patch: { triggers: 'hide-high' }, added: 2 },
        ]);
    });

    it('skips levels that add nothing and lands on show-all', () => {
        const e = run([show({ id: 1, trigger: 'high' })], avail(onNetflix(1)), settings({ triggers: 'hide-high' }));
        expect(e.suggestions).toEqual([
            { kind: 'patch', label: 'Show all warnings', patch: { triggers: 'show-all' }, added: 1 },
        ]);
    });

    it('is not offered at show-all', () => {
        const e = run([show({ id: 1, queer_death: true })], avail(onNetflix(1)), settings({ triggers: 'show-all', hideQueerDeath: true }));
        expect(e.suggestions).toEqual([]);
    });
});

describe('stars suggestion', () => {
    const starsOn = (tiers: Settings['starTiers']) => settings({ starsOnly: true, starTiers: tiers });

    it('names the missing tiers', () => {
        const e = run([show({ id: 1, star: 'silver' }), show({ id: 2, star: 'bronze' })], avail({ ...onNetflix(1), ...onNetflix(2) }), starsOn(['gold']));
        expect(e.suggestions).toEqual([
            { kind: 'patch', label: 'Include Silver and Bronze stars', patch: { starTiers: ['gold', 'silver', 'bronze'] }, added: 2 },
        ]);
    });

    it('names one missing tier', () => {
        const e = run([show({ id: 1, star: 'gold' })], avail(onNetflix(1)), starsOn(['silver', 'bronze']));
        expect(labels(e)).toEqual(['Include Gold stars']);
    });

    it('lists three missing tiers in gold, silver, bronze order', () => {
        const e = run([show({ id: 1, star: 'gold' })], avail(onNetflix(1)), starsOn([]));
        expect(labels(e)).toEqual(['Include Gold, Silver and Bronze stars']);
    });

    it('lists gold and bronze when silver is picked', () => {
        const e = run([show({ id: 1, star: 'gold' })], avail(onNetflix(1)), starsOn(['silver']));
        expect(labels(e)).toEqual(['Include Gold and Bronze stars']);
    });

    it('offers showing unstarred shows when all tiers are picked', () => {
        const e = run([show({ id: 1, star: null })], avail(onNetflix(1)), starsOn(['gold', 'silver', 'bronze']));
        expect(e.suggestions).toEqual([
            { kind: 'patch', label: 'Show shows without a star', patch: { starsOnly: false }, added: 1 },
        ]);
    });

    it('falls back to unstarred shows when the missing tiers add nothing', () => {
        const e = run([show({ id: 1, star: null })], avail(onNetflix(1)), starsOn(['gold']));
        expect(labels(e)).toEqual(['Show shows without a star']);
    });

    it('is not offered when starsOnly is off', () => {
        const e = run([show({ id: 1, queer_death: true })], avail(onNetflix(1)), settings({ hideQueerDeath: true }));
        expect(e.suggestions).toEqual([]);
    });
});

describe('trope suggestions', () => {
    it('clears included tropes, keeping excludes', () => {
        const e = run(
            [show({ id: 1, tropes: [103] })],
            avail(onNetflix(1)),
            settings({ tropes: { 101: 'include', 102: 'exclude' } }),
        );
        expect(e.reason).toBe('included');
        expect(e.included).toBe('tropes');
        expect(e.suggestions).toEqual([
            { kind: 'patch', label: 'Clear included tropes', patch: { tropes: { 102: 'exclude' } }, added: 1 },
        ]);
    });

    it('offers one suggestion per excluded trope that adds shows, by trope name', () => {
        const e = run(
            [show({ id: 1, tropes: [102] }), show({ id: 2, tropes: [101] })],
            avail({ ...onNetflix(1), ...onNetflix(2) }),
            settings({ tropes: { 102: 'exclude', 101: 'exclude' } }),
        );
        expect(e.suggestions).toEqual([
            { kind: 'patch', label: 'Stop excluding Trope 101', patch: { tropes: { 102: 'exclude' } }, added: 1 },
            { kind: 'patch', label: 'Stop excluding Trope 102', patch: { tropes: { 101: 'exclude' } }, added: 1 },
        ]);
    });

    it('ignores an excluded trope the catalogue no longer has', () => {
        const e = run([show({ id: 1, trigger: 'high' })], avail(onNetflix(1)), settings({ tropes: { 999: 'exclude' }, triggers: 'hide-high' }));
        expect(labels(e)).toEqual(['Show all warnings']);
    });

    it('does not count an unknown included trope as a reason or a clear suggestion', () => {
        const e = run([show({ id: 1, queer_death: true })], avail(onNetflix(1)), settings({ tropes: { 999: 'include' }, hideQueerDeath: true }));
        // Not 'included': the unknown trope is ignored, so the death switch is all that hides the show.
        expect(e.reason).toBe('queer-death');
        expect(e.suggestions).toEqual([]);
    });
});

describe('genre suggestions', () => {
    it('clears included genres, keeping excludes', () => {
        const e = run(
            [show({ id: 1, genres: [203] })],
            avail(onNetflix(1)),
            settings({ genres: { 201: 'include', 202: 'exclude' } }),
        );
        expect(e.reason).toBe('included');
        expect(e.included).toBe('genres');
        expect(e.suggestions).toEqual([
            { kind: 'patch', label: 'Clear included genres', patch: { genres: { 202: 'exclude' } }, added: 1 },
        ]);
    });

    it('offers one suggestion per excluded genre that adds shows, by genre name, and leaves tropes alone', () => {
        const e = run(
            [show({ id: 1, genres: [202] }), show({ id: 2, genres: [201] }), show({ id: 3, genres: [203], tropes: [101] })],
            avail({ ...onNetflix(1), ...onNetflix(2), ...onNetflix(3) }),
            settings({ genres: { 202: 'exclude', 201: 'exclude', 203: 'exclude' }, tropes: { 101: 'exclude' } }),
        );
        expect(e.reason).toBe('filters');
        expect(e.included).toBeUndefined();
        // Genre 203 alone adds nothing: show 3 is still hidden by its excluded trope.
        expect(e.suggestions).toEqual([
            { kind: 'patch', label: 'Stop excluding Genre 201', patch: { genres: { 202: 'exclude', 203: 'exclude' } }, added: 1 },
            { kind: 'patch', label: 'Stop excluding Genre 202', patch: { genres: { 201: 'exclude', 203: 'exclude' } }, added: 1 },
        ]);
    });

    it('offers clearing either list when both have includes, only where it adds shows', () => {
        // Show 1 has an included trope but not an included genre; show 2 the reverse.
        const e = run(
            [show({ id: 1, genres: [203], tropes: [101] }), show({ id: 2, genres: [201], tropes: [103] }), show({ id: 3, genres: [201], tropes: [103] })],
            avail({ ...onNetflix(1), ...onNetflix(2), ...onNetflix(3) }),
            settings({ genres: { 201: 'include' }, tropes: { 101: 'include' } }),
        );
        expect(e.reason).toBe('included');
        expect(e.included).toBe('both');
        expect(e.suggestions).toEqual([
            { kind: 'patch', label: 'Clear included tropes', patch: { tropes: {} }, added: 2 },
            { kind: 'patch', label: 'Clear included genres', patch: { genres: {} }, added: 1 },
        ]);
    });

    it('does not offer clearing genres when that adds nothing', () => {
        const e = run(
            [show({ id: 1, genres: [203], tropes: [102] })],
            avail(onNetflix(1)),
            settings({ genres: { 201: 'include' }, tropes: { 101: 'include' } }),
        );
        expect(e.included).toBe('both');
        expect(e.suggestions).toEqual([]);
    });

    it('ignores genres the catalogue no longer has', () => {
        const e = run([show({ id: 1, trigger: 'high' })], avail(onNetflix(1)), settings({ genres: { 999: 'include', 998: 'exclude' }, triggers: 'hide-high' }));
        expect(e.reason).toBe('filters');
        expect(labels(e)).toEqual(['Show all warnings']);
    });

    it('puts genre suggestions before trope ones on a tie', () => {
        const e = run(
            [show({ id: 1, genres: [201] }), show({ id: 2, tropes: [101] })],
            avail({ ...onNetflix(1), ...onNetflix(2) }),
            settings({ genres: { 201: 'exclude' }, tropes: { 101: 'exclude' } }),
        );
        expect(labels(e)).toEqual(['Stop excluding Genre 201', 'Stop excluding Trope 101']);
    });
});

describe('ranking and cap', () => {
    it('ranks by added, most first, and keeps ties in candidate order', () => {
        const shows = [
            show({ id: 1, trigger: 'high' }),
            show({ id: 2, tropes: [102] }),
            show({ id: 3, tropes: [102] }),
            show({ id: 4 }),
        ];
        const e = run(shows, avail({ ...onNetflix(1), ...onNetflix(2), ...onNetflix(3), ...onHulu(4) }), settings({ triggers: 'hide-high', tropes: { 102: 'exclude' } }));
        expect(e.suggestions.map((s) => [s.label, s.added])).toEqual([
            ['Stop excluding Trope 102', 2],
            ['Add more streaming services', 1],
            ['Show all warnings', 1],
        ]);
    });

    it('keeps only the first three', () => {
        // Each show is blocked by exactly one filter, so five loosenings each add one.
        const shows = [
            show({ id: 1, star: 'silver' }),
            show({ id: 2, star: 'silver', trigger: 'high' }),
            show({ id: 3, star: 'gold' }),
            show({ id: 4, star: 'silver', tropes: [102] }),
            show({ id: 5, star: 'silver', tropes: [103] }),
        ];
        const e = run(
            shows,
            avail({ ...onHulu(1), ...onNetflix(2), ...onNetflix(3), ...onNetflix(4), ...onNetflix(5) }),
            settings({ triggers: 'hide-high', starsOnly: true, starTiers: ['silver'], tropes: { 102: 'exclude', 103: 'exclude' } }),
        );
        expect(labels(e)).toEqual(['Add more streaming services', 'Show all warnings', 'Include Gold and Bronze stars']);
    });
});

describe('reason', () => {
    it('is no-shows-on-services when nothing streams on the picked services, with only the services suggestion', () => {
        const e = run([show({ id: 1 })], avail(onHulu(1)), settings({ triggers: 'hide-any' }));
        expect(e.reason).toBe('no-shows-on-services');
        expect(e.suggestions).toEqual([{ kind: 'services', label: 'Add more streaming services', added: 1 }]);
    });

    it('has no suggestions when no show streams anywhere', () => {
        const e = run([show({ id: 1 })], avail(), settings());
        expect(e.reason).toBe('no-shows-on-services');
        expect(e.suggestions).toEqual([]);
    });

    it('is included, naming tropes, when a known trope is included', () => {
        const e = run([show({ id: 1, tropes: [102] })], avail(onNetflix(1)), settings({ tropes: { 101: 'include' } }));
        expect(e.reason).toBe('included');
        expect(e.included).toBe('tropes');
    });

    it('is filters otherwise', () => {
        const e = run([show({ id: 1, tropes: [102] })], avail(onNetflix(1)), settings({ tropes: { 102: 'exclude' } }));
        expect(e.reason).toBe('filters');
    });
});

describe('watched and rated suggestions', () => {
    // 1 and 2 are watched; 2 and 3 are rated Meh or lower.
    const marks: Marks = { watched: new Set([1, 2]), rated: new Set([2, 3]), lowRated: new Set([2, 3]), ratings: new Map(), liked: new Set(), likedAt: new Map(), hidden: new Set(), watchList: new Set() };
    const three = () => [show({ id: 1 }), show({ id: 2 }), show({ id: 3 })];
    const a = () => avail({ ...onNetflix(1), ...onNetflix(2), ...onNetflix(3) });

    it("offers showing watched shows again when that brings shows back", () => {
        const e = run([show({ id: 1 })], avail(onNetflix(1)), settings({ hideWatched: true }), undefined, marks);
        expect(e.suggestions).toEqual([{ kind: 'patch', label: UNHIDE_WATCHED, patch: { hideWatched: false }, added: 1 }]);
        expect(e.reason).toBe('filters');
    });

    it('offers showing low-rated shows again when that brings shows back', () => {
        const e = run([show({ id: 3 })], avail(onNetflix(3)), settings({ hideLowRated: true }), undefined, marks);
        expect(e.suggestions).toEqual([{ kind: 'patch', label: UNHIDE_LOW_RATED, patch: { hideLowRated: false }, added: 1 }]);
    });

    it('offers each that adds shows, most added first', () => {
        // Off: watched alone brings back 1; low-rated alone brings back 3; 2 needs both.
        const e = run(three(), a(), settings({ hideWatched: true, hideLowRated: true }), undefined, marks);
        expect(labels(e)).toEqual([UNHIDE_WATCHED, UNHIDE_LOW_RATED]);
        expect(e.suggestions.map((x) => x.added)).toEqual([1, 1]);
    });

    it('offers neither when it would add nothing', () => {
        const e = run([show({ id: 2, queer_death: true })], avail(onNetflix(2)), settings({ hideQueerDeath: true, hideWatched: true }), undefined, marks);
        expect(labels(e)).not.toContain(UNHIDE_WATCHED);
    });

    it('offers neither when the switches are off', () => {
        const e = run([show({ id: 1, trigger: 'high' })], avail(onNetflix(1)), settings({ triggers: 'hide-high' }), undefined, marks);
        expect(labels(e)).toEqual(['Show all warnings']);
    });

    it('still names the death switch when it is all that hides the shows', () => {
        const e = run([show({ id: 5, queer_death: true })], avail(onNetflix(5)), settings({ hideWatched: true, hideLowRated: true }), undefined, marks);
        expect(e.reason).toBe('queer-death');
        expect(e.suggestions).toEqual([]);
    });
});

describe('Not for me', () => {
    it('nothingMatches never offers to undo Not for me', () => {
        const shows = () => [show({ id: 1, trigger: 'high' }), show({ id: 2, trigger: 'high' })];
        const a = avail({ ...onNetflix(1), ...onHulu(2) });
        const s = settings({ triggers: 'hide-high' });
        // Unhidden, there are suggestions to make; hidden, nothing brings a show back.
        expect(run(shows(), a, s).suggestions).not.toEqual([]);
        const e = run(shows(), a, s, undefined, { ...NO_MARKS, hidden: new Set([1, 2]) });
        expect(e.suggestions).toEqual([]);
    });
});

describe('safety filters', () => {
    it('suggests nothing when only hideQueerDeath hides the shows, and says so', () => {
        const e = run([show({ id: 1, queer_death: true })], avail(onNetflix(1)), settings({ hideQueerDeath: true }));
        expect(e.reason).toBe('queer-death');
        expect(e.suggestions).toEqual([]);
    });

    it('says so with included tropes too, when only hideQueerDeath hides the shows', () => {
        const e = run(
            [show({ id: 1, queer_death: true, tropes: [101] })],
            avail(onNetflix(1)),
            settings({ hideQueerDeath: true, tropes: { 101: 'include' } }),
            [101],
        );
        expect(e.reason).toBe('queer-death');
        expect(e.suggestions).toEqual([]);
    });

    it('keeps the usual reason when another loosening would also add shows', () => {
        const e = run(
            [show({ id: 1, queer_death: true }), show({ id: 2, trigger: 'high' })],
            avail({ ...onNetflix(1), ...onNetflix(2) }),
            settings({ hideQueerDeath: true, triggers: 'hide-high' }),
        );
        expect(e.reason).toBe('filters');
        expect(labels(e)).toEqual(['Show all warnings']);
    });

    it('keeps the usual reason when turning hideQueerDeath off would add nothing', () => {
        const e = run([show({ id: 1, queer_death: true, star: 'anti' })], avail(onNetflix(1)), settings({ hideQueerDeath: true, showAnti: false }));
        expect(e.reason).toBe('filters');
    });

    it('never loosens showAnti', () => {
        const e = run([show({ id: 1, star: 'anti' })], avail(onNetflix(1)), settings({ showAnti: false }));
        expect(e.suggestions).toEqual([]);
    });
});
