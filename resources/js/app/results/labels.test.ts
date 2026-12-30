import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings } from '../../store';
import type { Availability, Catalogue, Show } from '../types';
import {
    applyLabel,
    cardText,
    chips,
    countLabel,
    filterSummary,
    headerLine,
    hidingText,
    SORT_CHOICES,
    termSummary,
    TRIGGER_HELP,
    TRIGGER_SEGMENTS,
} from './labels';

function show(overrides: Partial<Show> = {}): Show {
    return {
        id: 1, slug: 's', title: 'S', url: '', added: null, year_start: null, year_end: null, seasons: null, on_air: false,
        formats: [], countries: [], stations: [], genres: [], tropes: [], queer_death: false,
        trigger: null, star: null, we_love: false, lwtv_score: null, viewer_score: null, viewer_votes: null,
        tmdb_id: null, similar: [], ...overrides,
    };
}

const cat: Catalogue = {
    schema_version: 1, generated_at: '', data_version: '',
    terms: {
        tropes: { 101: { slug: 'a', name: 'Zebra', category: 'na' }, 102: { slug: 'b', name: 'Apple', category: 'na' }, 103: { slug: 'c', name: 'Mango', category: 'na' } },
        genres: { 201: { slug: 'drama', name: 'Drama' }, 202: { slug: 'comedy', name: 'Comedy' }, 203: { slug: 'horror', name: 'Horror' } },
        formats: { 7: { slug: 'tv', name: 'TV Show' } }, countries: {}, stations: {},
    },
    shows: [],
    airing: [],
};

const names = ['Netflix', 'Max', 'Prime Video', 'Hulu', 'Tubi'];
const slugs = ['netflix', 'max', 'prime', 'hulu', 'tubi'];
const av: Availability = {
    schema_version: 1, generated_at: '', data_version: '', attribution: { text: '', url: '' },
    services: Object.fromEntries(slugs.map((s, i) => [s, { name: names[i] }])),
    providers: {},
    regions: { US: { name: 'United States', services: slugs } },
    shows: {},
};

const base = (o: Partial<Settings> = {}): Settings => ({ ...defaultSettings(), region: 'US', ...o });

describe('headerLine', () => {
    it('lists services in region order', () => {
        expect(headerLine(av, base({ services: ['max', 'netflix'] }))).toBe('United States · Netflix, Max');
    });
    it('shows +N more past three, not at three', () => {
        expect(headerLine(av, base({ services: slugs.slice(0, 3) }))).toBe('United States · Netflix, Max, Prime Video');
        expect(headerLine(av, base({ services: slugs }))).toBe('United States · Netflix, Max, Prime Video +2 more');
        expect(headerLine(av, base({ services: slugs.slice(0, 4) }))).toBe('United States · Netflix, Max, Prime Video +1 more');
    });
    it('handles all services and a missing region', () => {
        expect(headerLine(av, base())).toBe('United States · All services');
        expect(headerLine(av, base({ region: null }))).toBe('No country chosen');
        expect(headerLine(av, base({ region: 'ZZ' }))).toBe('No country chosen');
    });
});

describe('chips', () => {
    it('is empty for defaults', () => {
        expect(chips(cat, base())).toEqual([]);
    });
    it('does not count the sort order, whichever it is, since it hides nothing', () => {
        for (const { value } of SORT_CHOICES) {
            expect(chips(cat, base({ sort: value }))).toEqual([]);
            expect(filterSummary(cat, base({ sort: value }))).toEqual({ genres: [], include: [] });
        }
    });
    it('has one chip for "Only shows I\'ve rated", and none for the filters it pauses', () => {
        const s = base({ ratedOnly: true, triggers: 'hide-high', starsOnly: true, tropes: { 101: 'include' } });
        expect(chips(cat, s)).toEqual([
            {
                key: 'rated-only',
                icon: null,
                text: "Only shows I've rated",
                name: "Only shows I've rated, open filters",
                removeName: "Remove Only shows I've rated",
                remove: { ratedOnly: false },
            },
        ]);
    });
    it('has no chip for the hide switches: the Hiding line names them', () => {
        expect(chips(cat, base({ hideWatched: true, hideLowRated: true, hideQueerDeath: true }))).toEqual([]);
    });
    it('orders included, excluded (by name), then others, skipping unknown tropes', () => {
        const s = base({
            tropes: { 101: 'include', 102: 'include', 103: 'exclude', 999: 'include' },
            triggers: 'hide-high', starsOnly: true, starTiers: ['bronze', 'gold'], showAnti: true,
        });
        expect(chips(cat, s).map(({ remove, removeName, ...c }) => c)).toEqual([
            { key: 'trope-102', icon: '✓', text: 'Apple', name: 'Apple, included, open filters' },
            { key: 'trope-101', icon: '✓', text: 'Zebra', name: 'Zebra, included, open filters' },
            { key: 'trope-103', icon: '✕', text: 'Mango', name: 'Mango, excluded, open filters' },
            { key: 'triggers', icon: null, text: 'Hiding High', name: 'Hiding High, open filters' },
            { key: 'stars', icon: null, text: 'Gold and Bronze only', name: 'Gold and Bronze only, open filters' },
            { key: 'anti', icon: null, text: 'Showing Black stars', name: 'Showing Black stars, open filters' },
        ]);
    });
    it('words trigger levels and star lists', () => {
        const text = (s: Partial<Settings>) => chips(cat, base(s)).map((c) => c.text);
        expect(text({ triggers: 'hide-med-high' })).toEqual(['Hiding Medium and High']);
        expect(text({ triggers: 'hide-any' })).toEqual(['Hiding any warning']);
        expect(text({ starsOnly: true })).toEqual(['Starred only']);
        expect(text({ starsOnly: true, starTiers: ['silver', 'gold'] })).toEqual(['Gold and Silver only']);
        expect(text({ starsOnly: true, starTiers: ['bronze', 'silver', 'gold'] })).toEqual(['Starred only']);
        expect(text({ starsOnly: true, starTiers: ['silver'] })).toEqual(['Silver only']);
        expect(text({ starsOnly: true, starTiers: [] })).toEqual(['No star picked']);
    });
});

describe('cardText', () => {
    const r = (o: Partial<Show>, services: string[]) => ({ show: show(o), services });
    it('builds every line', () => {
        expect(cardText(r({ year_start: 2019, formats: [7], star: 'gold', lwtv_score: 88, trigger: 'low' }, ['netflix', 'max']), cat, av, base())).toEqual({
            meta: '2019 · TV Show', trope: '', onAir: false, death: false, weLove: false, service: 'Netflix +1', star: 'gold', starLabel: 'Gold star', serviceStar: 'Netflix +1 · Gold star', score: 88, warning: 'Low warning', hasWarning: true,
        });
    });
    it('puts the season count between the year and the format', () => {
        const meta = (o: Partial<Show>) => cardText(r(o, ['max']), cat, av, base()).meta;
        expect(meta({ year_start: 2019, seasons: 3, formats: [7] })).toBe('2019 · 3 seasons · TV Show');
        expect(meta({ year_start: 2019, seasons: 1, formats: [7] })).toBe('2019 · 1 season · TV Show');
        expect(meta({ seasons: 2 })).toBe('2 seasons');
        expect(meta({ year_start: 2019, seasons: null, formats: [7] })).toBe('2019 · TV Show');
        expect(meta({ seasons: 1200, formats: [7] })).toBe('1,200 seasons · TV Show');
    });
    it('leaves out the service part when the show is on none of the picked services', () => {
        expect(cardText(r({ star: 'gold' }, []), cat, av, base()).serviceStar).toBe('Gold star');
    });
    it('handles gaps', () => {
        expect(cardText(r({}, ['max']), cat, av, base())).toEqual({
            meta: '', trope: '', onAir: false, death: false, weLove: false, service: 'Max', star: null, starLabel: '', serviceStar: 'Max · No star', score: null, warning: 'No warning listed', hasWarning: false,
        });
        expect(cardText(r({ on_air: true }, ['max']), cat, av, base()).onAir).toBe(true);
        expect(cardText(r({ queer_death: true }, ['max']), cat, av, base()).death).toBe(true);
        expect(cardText(r({ we_love: true }, ['max']), cat, av, base()).weLove).toBe(true);
        expect(cardText(r({ year_start: 2001, trigger: 'med', star: 'anti' }, ['max']), cat, av, base())).toMatchObject({
            meta: '2001', service: 'Max', star: 'anti', starLabel: 'Black star', warning: 'Medium warning',
        });
        expect(cardText(r({ formats: [7], trigger: 'high', star: 'silver' }, ['max']), cat, av, base())).toMatchObject({
            meta: 'TV Show', service: 'Max', star: 'silver', starLabel: 'Silver star', warning: 'High warning',
        });
        expect(cardText(r({ star: 'bronze', formats: [99] }, ['x']), cat, av, base())).toMatchObject({
            meta: '', service: 'x', star: 'bronze', starLabel: 'Bronze star',
        });
    });
});

describe('filterSummary', () => {
    it('is empty for defaults', () => {
        expect(filterSummary(cat, base())).toEqual({ genres: [], include: [] });
    });
    it('lists included tropes by name, and leaves what is hidden to the chips and the Hiding line', () => {
        const s = base({
            tropes: { 101: 'include', 102: 'include', 103: 'exclude', 999: 'exclude' },
            hideQueerDeath: true, triggers: 'hide-med-high',
        });
        expect(filterSummary(cat, s)).toEqual({ genres: [], include: ['Apple', 'Zebra'] });
    });
});

describe('hidingText', () => {
    const none = { hideWatched: false, hideLowRated: false, hideQueerDeath: false };
    it('says Nothing when no switch is on', () => {
        expect(hidingText(base(none))).toBe('Nothing');
    });
    it('names the death switch by default', () => {
        expect(hidingText(base())).toBe('Queer character deaths');
    });
    it('names each switch on its own', () => {
        expect(hidingText(base({ ...none, hideWatched: true }))).toBe("Shows I've watched");
        expect(hidingText(base({ ...none, hideLowRated: true }))).toBe('Shows I rated Meh or lower');
    });
    it('names all three in order, capitalising only the first', () => {
        expect(hidingText(base({ hideWatched: true, hideLowRated: true, hideQueerDeath: true }))).toBe(
            "Shows I've watched, shows I rated Meh or lower, queer character deaths",
        );
        expect(hidingText(base({ ...none, hideLowRated: true, hideQueerDeath: true }))).toBe(
            'Shows I rated Meh or lower, queer character deaths',
        );
    });
    it('counts Not for me shows in place of Nothing', () => {
        expect(hidingText(base(none), 3)).toBe('3 shows I marked Not for me');
        expect(hidingText(base(none), 0)).toBe('Nothing');
    });
    it('names Not for me shows after the switches', () => {
        expect(hidingText(base({ ...none, hideWatched: true }), 1)).toBe("Shows I've watched, 1 show I marked Not for me");
    });
    it('ignores the trigger level and excluded terms, which have chips', () => {
        expect(hidingText(base({ ...none, triggers: 'hide-any', tropes: { 103: 'exclude' } }))).toBe('Nothing');
    });
});

describe('genres', () => {
    const s = base({
        genres: { 201: 'include', 202: 'include', 203: 'exclude', 999: 'include' },
        tropes: { 102: 'include', 103: 'exclude' },
        triggers: 'hide-high',
    });
    it('puts genre chips before trope chips, included then excluded, by name', () => {
        expect(chips(cat, s).map(({ remove, removeName, ...c }) => c)).toEqual([
            { key: 'genre-202', icon: '✓', text: 'Comedy', name: 'Comedy, included, open filters' },
            { key: 'genre-201', icon: '✓', text: 'Drama', name: 'Drama, included, open filters' },
            { key: 'genre-203', icon: '✕', text: 'Horror', name: 'Horror, excluded, open filters' },
            { key: 'trope-102', icon: '✓', text: 'Apple', name: 'Apple, included, open filters' },
            { key: 'trope-103', icon: '✕', text: 'Mango', name: 'Mango, excluded, open filters' },
            { key: 'triggers', icon: null, text: 'Hiding High', name: 'Hiding High, open filters' },
        ]);
    });
    it('a genre chip removes only that genre', () => {
        const remove = Object.fromEntries(chips(cat, s).map((c) => [c.key, c]));
        expect(remove['genre-201'].remove).toEqual({ genres: { 202: 'include', 203: 'exclude', 999: 'include' } });
        expect(remove['genre-203'].remove).toEqual({ genres: { 201: 'include', 202: 'include', 999: 'include' } });
        expect(remove['genre-201'].removeName).toBe('Remove Drama');
    });
    it('gives included genres their own summary line, apart from included tropes', () => {
        expect(filterSummary(cat, s)).toEqual({ genres: ['Comedy', 'Drama'], include: ['Apple'] });
    });
});

describe('chip removal', () => {
    it('each chip carries the change that removes it', () => {
        const s = base({
            tropes: { 101: 'include', 103: 'exclude' },
            triggers: 'hide-any', starsOnly: true, showAnti: true,
        });
        const remove = Object.fromEntries(chips(cat, s).map((c) => [c.key, c.remove]));
        expect(remove['trope-101']).toEqual({ tropes: { 103: 'exclude' } });
        expect(remove['trope-103']).toEqual({ tropes: { 101: 'include' } });
        expect(remove.triggers).toEqual({ triggers: 'show-all' });
        expect(remove.stars).toEqual({ starsOnly: false });
        expect(remove.anti).toEqual({ showAnti: false });
        expect(chips(cat, s)[0].removeName).toBe('Remove Zebra');
    });
});

describe('card trope', () => {
    const trope = (tropes: number[], s: Settings = base()) =>
        cardText({ show: show({ tropes }), services: ['max'] }, cat, av, s).trope;
    it('shows the first trope by name', () => {
        expect(trope([101, 102, 103])).toBe('Apple');
    });
    it('prefers a trope the person included', () => {
        expect(trope([101, 102, 103], base({ tropes: { 103: 'include' } }))).toBe('Mango');
    });
    it('ignores an exclude, and tropes the catalogue no longer has', () => {
        expect(trope([999, 101], base({ tropes: { 101: 'exclude' } }))).toBe('Zebra');
        expect(trope([999])).toBe('');
    });
});

describe('counts and triggers', () => {
    it('formats counts', () => {
        expect(countLabel(1204)).toBe('1,204 shows');
        expect(countLabel(1)).toBe('1 show');
        expect(countLabel(0)).toBe('0 shows');
        expect(applyLabel(1204)).toBe('Show 1,204 Shows');
        expect(applyLabel(1)).toBe('Show 1 Show');
        expect(applyLabel(0)).toBe('Show 0 Shows');
    });
    it('has segments and help for every level', () => {
        expect(TRIGGER_SEGMENTS.map((t) => [t.value, t.short, t.name])).toEqual([
            ['show-all', 'Show all', 'Show all warnings'],
            ['hide-high', 'Hide High', 'Hide High warnings'],
            ['hide-med-high', 'Hide Med+', 'Hide Medium and High warnings'],
            ['hide-any', 'Hide any', 'Hide any warning'],
        ]);
        expect(TRIGGER_HELP['hide-any']).toBe('Hiding shows with any warning. Unrated shows always appear.');
        expect(TRIGGER_HELP['show-all']).toBe('Showing every show, whatever its warning.');
        expect(TRIGGER_HELP['hide-high']).toBe('Hiding shows with High warnings. Unrated shows always appear.');
        expect(TRIGGER_HELP['hide-med-high']).toBe('Hiding shows with Medium or High warnings. Unrated shows always appear.');
    });
});

describe('termSummary', () => {
    const dict = { 1: { slug: 'a', name: 'A' }, 2: { slug: 'b', name: 'B' }, 3: { slug: 'c', name: 'C' } };
    it.each([
        [{}, 'Any', 'Any'],
        [{ 1: 'include', 2: 'include' }, '2 included', '2 included'],
        [{ 1: 'include', 2: 'include', 3: 'exclude' }, '2 included · 1 excluded', '2 included, 1 excluded'],
        [{ 3: 'exclude' }, '1 excluded', '1 excluded'],
    ] as Array<[Record<number, 'include' | 'exclude'>, string, string]>)('%j reads "%s"', (choices, text, spoken) => {
        expect(termSummary(choices, dict)).toEqual({ text, spoken });
    });

    it('ignores ids the dictionary no longer has', () => {
        expect(termSummary({ 9: 'include', 3: 'exclude' }, dict)).toEqual({ text: '1 excluded', spoken: '1 excluded' });
    });
});
