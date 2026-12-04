import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings } from '../../store';
import type { Availability, Catalogue, OfferType, Show } from '../types';
import { nothingMatches, TRIGGER_LADDER, type Empty } from './suggest';

let nextId = 1;
function show(overrides: Partial<Show> = {}): Show {
    const id = overrides.id ?? nextId++;
    return {
        id,
        slug: `show-${id}`,
        title: `Show ${id}`,
        url: '',
        year_start: null,
        year_end: null,
        on_air: false,
        formats: [],
        countries: [],
        stations: [],
        genres: [],
        tropes: [],
        queer_death: false,
        trigger: null,
        star: null,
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
    for (const id of tropeIds) tropes[id] = { slug: `t${id}`, name: `Trope ${id}` };
    return {
        schema_version: 1,
        generated_at: '',
        data_version: '',
        terms: { tropes, genres: {}, formats: {}, countries: {}, stations: {} },
        shows,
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

function run(shows: Show[], a: Availability, s: Settings, tropeIds?: number[]): Empty {
    const empty = nothingMatches(catalogue(shows, tropeIds), a, s);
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
        expect(e.reason).toBe('tropes');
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
        // Not 'tropes': the unknown trope is ignored, so the death switch is all that hides the show.
        expect(e.reason).toBe('queer-death');
        expect(e.suggestions).toEqual([]);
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

    it('is tropes when a known trope is included', () => {
        const e = run([show({ id: 1, tropes: [102] })], avail(onNetflix(1)), settings({ tropes: { 101: 'include' } }));
        expect(e.reason).toBe('tropes');
    });

    it('is filters otherwise', () => {
        const e = run([show({ id: 1, tropes: [102] })], avail(onNetflix(1)), settings({ tropes: { 102: 'exclude' } }));
        expect(e.reason).toBe('filters');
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
