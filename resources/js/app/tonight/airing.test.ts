import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings } from '../../store';
import { catalogue, show } from '../search/test-helpers';
import type { AiringEntry, Availability, Show } from '../types';
import { NO_MARKS, type Marks } from '../results/marks';
import { airingDays, airingMark, allDayReason, allDayTime, onYourServices, scoreTone, splitWeek, tonightDay, withTonight } from './airing';

const now = new Date('2026-12-30T22:00:00Z');
const settings: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: ['netflix'] };

function entry(s: Show, p: Partial<AiringEntry> = {}): AiringEntry {
    return {
        show_id: s.id,
        airs_at: '2027-01-02T01:00:00Z',
        air_date: '2027-01-01',
        season: 4,
        episode: 7,
        episode_title: null,
        all_day: false,
        ...p,
    };
}

const allDay = (s: Show, date: string, p: Partial<AiringEntry> = {}) =>
    entry(s, { all_day: true, air_date: date, airs_at: `${date}T00:00:00Z`, ...p });

const alpha = show('Alpha', { stations: [1, 2], lwtv_score: 84 });
const beta = show('Beta');
const gamma = show('Gamma');

const availability: Availability = {
    schema_version: 1,
    generated_at: '',
    data_version: '',
    attribution: { text: '', url: '' },
    services: { netflix: { name: 'Netflix' } },
    providers: { 1: { name: 'Netflix', service: 'netflix', logo: null } },
    regions: { US: { name: 'United States', services: ['netflix'] } },
    shows: { [alpha.id]: { US: { flatrate: [1] } } },
};

function days(airing: AiringEntry[], timeZone = 'America/New_York', locale = 'en-US', a: Availability | null = availability) {
    const c = { ...catalogue([alpha, beta, gamma], { stations: { 1: 'The CW', 2: 'Netflix' } }), airing };
    return airingDays(c, a, settings, now, timeZone, locale);
}

/** Some ICU versions put a narrow no-break space before AM and PM. */
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('airingDays', () => {
    it('places a timed entry by the local day and time', () => {
        const [day] = days([entry(alpha)]);
        expect(day.key).toBe('2027-01-01');
        expect(plain(day.rows[0].time)).toBe('8:00 PM');
        expect(day.rows[0]).toMatchObject({ show: alpha, allDay: false });
    });

    it('places an all-day entry on air_date as given', () => {
        const [day] = days([allDay(alpha, '2027-01-01')]);
        expect(day.key).toBe('2027-01-01');
        expect(day.rows[0]).toMatchObject({ time: 'All day', allDay: true });
    });

    it('words an all-day entry by its reason: a streaming drop streams any time, the rest are all day', () => {
        const got = days([
            allDay(alpha, '2027-01-01', { all_day_reason: 'streaming' }),
            allDay(beta, '2027-01-01', { all_day_reason: 'no_time' }),
            allDay(gamma, '2027-01-01'),
        ]);
        expect(got[0].rows.map((r) => [r.show.title, r.time, r.allDayReason])).toEqual([
            ['Alpha', 'Streams any time', 'streaming'],
            ['Beta', 'All day', 'no_time'],
            ['Gamma', 'All day', null],
        ]);
    });

    it('gives a timed entry no all-day reason', () => {
        const [day] = days([entry(alpha, { all_day_reason: null })]);
        expect(day.rows[0]).toMatchObject({ allDay: false, allDayReason: null });
    });

    it('labels days in the locale, marking today', () => {
        const got = days([allDay(alpha, '2027-01-01'), allDay(beta, '2026-12-30')], 'America/New_York', 'en-GB');
        expect(got.map((d) => d.label)).toEqual(['Tonight · Wed 30 Dec', 'Fri 1 Jan']);
    });

    it('drops days before the phone\'s today, and never moves an all-day date', () => {
        const got = days([allDay(alpha, '2026-12-30'), allDay(beta, '2026-12-31')], 'Australia/Sydney', 'en-GB');
        expect(got.map((d) => d.key)).toEqual(['2026-12-31']);
        expect(got[0].label.startsWith('Tonight · ')).toBe(true);
        expect(got[0].rows.map((r) => r.show)).toEqual([beta]);
    });

    it('puts a UTC time from tomorrow on today where it is still today', () => {
        const [day] = days([entry(alpha, { airs_at: '2026-12-31T05:00:00Z' })], 'America/Los_Angeles');
        expect(day.key).toBe('2026-12-30');
        expect(day.label.startsWith('Tonight · ')).toBe(true);
        expect(plain(day.rows[0].time)).toBe('9:00 PM');
    });

    it('keeps a timed entry from earlier today', () => {
        const [day] = days([entry(alpha, { airs_at: '2026-12-30T13:00:00Z' })]);
        expect(day.key).toBe('2026-12-30');
    });

    it('names the episode', () => {
        const got = days([
            entry(alpha),
            entry(beta, { season: 5, episode: 1, episode_title: 'Pilot' }),
            entry(gamma, { season: null, episode: 1 }),
            entry(gamma, { airs_at: '2027-01-02T02:00:00Z', episode: null }),
        ]);
        expect(got[0].rows.map((r) => r.episode)).toEqual(['S4 E7', 'S5 E1 · Premiere', 'New episode', 'New episode']);
        expect(got[0].rows.map((r) => r.title)).toEqual([null, 'Pilot', null, null]);
    });

    it('gives the first station and the chosen service, when there are any', () => {
        const [day] = days([entry(alpha), entry(beta)]);
        expect(day.rows.map((r) => [r.station, r.service])).toEqual([['The CW', 'Netflix'], [null, null]]);
    });

    it('has no service without availability', () => {
        expect(days([entry(alpha)], 'America/New_York', 'en-US', null)[0].rows[0].service).toBeNull();
    });

    it('drops an unknown show, and has no days with nothing airing', () => {
        expect(days([entry(alpha, { show_id: 999999 })])).toEqual([]);
        expect(days([])).toEqual([]);
    });

    it('orders days, then all-day first, then by time, then by title', () => {
        const got = days([
            entry(alpha, { airs_at: '2027-01-02T02:00:00Z' }),
            entry(gamma),
            entry(beta),
            allDay(gamma, '2027-01-01'),
            allDay(beta, '2027-01-03'),
            allDay(alpha, '2026-12-31'),
        ]);
        expect(got.map((d) => d.key)).toEqual(['2026-12-31', '2027-01-01', '2027-01-03']);
        expect(got[1].rows.map((r) => [r.show.title, r.allDay])).toEqual([
            ['Gamma', true],
            ['Beta', false],
            ['Gamma', false],
            ['Alpha', false],
        ]);
    });
});

describe('onYourServices', () => {
    const delta = show('Delta');
    const onNetflix: Availability = { ...availability, shows: { [delta.id]: { US: { flatrate: [1] } } } };

    it('counts a show streaming on one of your services', () => {
        expect(onYourServices(delta, onNetflix, settings)).toBe(true);
        expect(onYourServices(delta, onNetflix, { ...settings, services: ['hulu'] })).toBe(false);
    });

    it('counts a show with a TV station, with or without availability', () => {
        expect(onYourServices(alpha, null, settings)).toBe(true);
        expect(onYourServices(alpha, availability, { ...settings, region: null })).toBe(true);
    });

    it('leaves out a show with no station and none of your services', () => {
        expect(onYourServices(beta, availability, settings)).toBe(false);
        expect(onYourServices(beta, null, settings)).toBe(false);
    });
});

describe('splitWeek', () => {
    const delta = show('Delta');
    const a: Availability = { ...availability, shows: { ...availability.shows, [delta.id]: { US: { flatrate: [1] } } } };
    const marks = (p: Partial<Marks>): Marks => ({ ...NO_MARKS, ...p });
    const week = (airing: AiringEntry[], av: Availability | null = a) => {
        const c = { ...catalogue([alpha, beta, gamma, delta], { stations: { 1: 'The CW', 2: 'Netflix' } }), airing };
        return airingDays(c, av, settings, now, 'America/New_York', 'en-GB');
    };
    const titles = (got: { rows: { show: Show }[] }[]) => got.map((d) => d.rows.map((r) => r.show.title));

    it('yours holds watch-listed shows, every service', () => {
        const { yours } = splitWeek(week([entry(beta), entry(delta)]), marks({ watchList: new Set([beta.id]) }), a, settings);
        expect(titles(yours)).toEqual([['Beta']]);
    });

    it('yours keeps every airing', () => {
        const d = week([allDay(alpha, '2027-01-01'), allDay(alpha, '2027-01-03')]);
        const { yours } = splitWeek(d, marks({ watchList: new Set([alpha.id]) }), a, settings);
        expect(yours.map((x) => x.rows.length)).toEqual([1, 1]);
        expect(yours.map((x) => x.key)).toEqual(['2027-01-01', '2027-01-03']);
    });

    it('others leaves out watch-listed and Not for me shows', () => {
        const d = week([entry(alpha), entry(delta)]);
        const { others } = splitWeek(d, marks({ watchList: new Set([alpha.id]), hidden: new Set([delta.id]) }), a, settings);
        expect(others).toEqual([]);
    });

    it('others keeps a station show not on your services', () => {
        const { others } = splitWeek(week([entry(alpha)]), NO_MARKS, a, { ...settings, services: ['hulu'] });
        expect(titles(others)).toEqual([['Alpha']]);
    });

    it('others drops a show with no station and none of your services', () => {
        const { others } = splitWeek(week([entry(alpha), entry(beta), entry(delta)]), NO_MARKS, a, settings);
        expect(titles(others)).toEqual([['Alpha', 'Delta']]);
    });

    it('others keeps station shows without availability', () => {
        const { others } = splitWeek(week([entry(alpha), entry(delta)], null), NO_MARKS, null, settings);
        expect(titles(others)).toEqual([['Alpha']]);
    });

    it('with no marks yet, yours is empty and others applies the services rule only', () => {
        const { yours, others } = splitWeek(week([entry(alpha), entry(beta)]), null, a, settings);
        expect(yours).toEqual([]);
        expect(titles(others)).toEqual([['Alpha']]);
    });

    it('empty days are dropped from each side', () => {
        const d = week([allDay(beta, '2027-01-01'), allDay(delta, '2027-01-02')]);
        const { yours, others } = splitWeek(d, marks({ watchList: new Set([beta.id]) }), a, settings);
        expect(yours.map((x) => x.key)).toEqual(['2027-01-01']);
        expect(others.map((x) => x.key)).toEqual(['2027-01-02']);
    });

    it('day labels are kept', () => {
        const d = week([allDay(beta, '2026-12-30')]);
        const { yours } = splitWeek(d, marks({ watchList: new Set([beta.id]) }), a, settings);
        expect(yours[0].label).toBe('Tonight · Wed 30 Dec');
    });
});

describe('tonightDay and withTonight', () => {
    const today = tonightDay(now, 'America/New_York', 'en-GB');

    it("names today's key and Tonight heading in the phone's own day", () => {
        expect(today).toEqual({ key: '2026-12-30', label: 'Tonight · Wed 30 Dec' });
        // Already the 31st in Sydney.
        expect(tonightDay(now, 'Australia/Sydney', 'en-GB')).toEqual({ key: '2026-12-31', label: 'Tonight · Thu 31 Dec' });
    });

    it('puts an empty Tonight first when nothing airs today but something does later', () => {
        const got = withTonight(days([allDay(alpha, '2027-01-01')], 'America/New_York', 'en-GB'), today);
        expect(got.map((d) => [d.key, d.label, d.rows.length])).toEqual([
            ['2026-12-30', 'Tonight · Wed 30 Dec', 0],
            ['2027-01-01', 'Fri 1 Jan', 1],
        ]);
    });

    it('adds nothing when nothing airs all week', () => {
        expect(withTonight([], today)).toEqual([]);
    });

    it('leaves the days as they are when something airs today', () => {
        const d = days([allDay(alpha, '2026-12-30'), allDay(beta, '2027-01-01')], 'America/New_York', 'en-GB');
        expect(withTonight(d, today)).toBe(d);
        expect(d[0].label).toBe('Tonight · Wed 30 Dec');
    });
});

describe('the score', () => {
    it("carries the show's LWTV score", () => {
        const [day] = days([entry(alpha), entry(beta, { airs_at: '2027-01-02T02:00:00Z' })]);
        expect(day.rows.map((r) => r.score)).toEqual([84, null]);
    });
});

describe('airingMark', () => {
    const marks = (p: Partial<Marks>): Marks => ({ ...NO_MARKS, ...p });
    const rated = (value: 1 | 2 | 3 | 4 | 5) => new Map([[alpha.id, { value, ratedAt: 1 }]]);

    it('is null while the device is still being read, and for a show with no mark', () => {
        expect(airingMark(null, alpha.id)).toBeNull();
        expect(airingMark(NO_MARKS, alpha.id)).toBeNull();
    });

    it('gives the rating with no Liked line, since the face already says it', () => {
        const m = marks({ ratings: rated(4), liked: new Set([alpha.id]) });
        expect(airingMark(m, alpha.id)).toEqual({ rating: 4, line: null });
    });

    it('says Liked for a show marked Liked and not rated', () => {
        expect(airingMark(marks({ liked: new Set([alpha.id]) }), alpha.id)).toEqual({ rating: null, line: 'liked' });
    });

    it('says Not for me for a hidden show, rated or not', () => {
        expect(airingMark(marks({ hidden: new Set([alpha.id]) }), alpha.id)).toEqual({ rating: null, line: 'hidden' });
        expect(airingMark(marks({ ratings: rated(2), hidden: new Set([alpha.id]) }), alpha.id)).toEqual({ rating: 2, line: 'hidden' });
    });
});

describe('scoreTone', () => {
    it('steps from red to green in bands of 20', () => {
        expect([0, 19, 20, 39, 40, 59, 60, 79, 80, 100].map(scoreTone)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
    });

    it('keeps a score outside 0 to 100 on the scale', () => {
        expect(scoreTone(-5)).toBe(1);
        expect(scoreTone(120)).toBe(5);
    });
});

describe('allDayReason', () => {
    it('reads streaming and no_time as sent', () => {
        expect(allDayReason(allDay(alpha, '2027-01-01', { all_day_reason: 'streaming' }))).toBe('streaming');
        expect(allDayReason(allDay(alpha, '2027-01-01', { all_day_reason: 'no_time' }))).toBe('no_time');
    });

    it('reads a missing, null or unknown reason as unknown', () => {
        expect(allDayReason(allDay(alpha, '2027-01-01'))).toBeNull();
        expect(allDayReason(allDay(alpha, '2027-01-01', { all_day_reason: null }))).toBeNull();
        // A value a later LezWatch.TV might send, which this app doesn't know.
        const later = { ...allDay(alpha, '2027-01-01'), all_day_reason: 'premiere' } as unknown as AiringEntry;
        expect(allDayReason(later)).toBeNull();
    });

    it('ignores a reason on a timed entry', () => {
        expect(allDayReason(entry(alpha, { all_day_reason: 'streaming' }))).toBeNull();
    });
});

describe('allDayTime', () => {
    it('says a streaming drop streams any time, and anything else is all day', () => {
        expect(allDayTime('streaming')).toBe('Streams any time');
        expect(allDayTime('no_time')).toBe('All day');
        expect(allDayTime(null)).toBe('All day');
    });
});
