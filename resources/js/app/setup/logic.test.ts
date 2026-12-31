import { describe, expect, it } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import type { Availability, Catalogue } from '../types';
import { zoneCountry } from './zones';
import {
    cleanServices,
    cleanTerms,
    defaultRegion,
    hasAntiShows,
    letterMarks,
    matchesSearch,
    regionOptions,
    tmdbLanguage,
    serviceGrid,
    termList,
} from './logic';

const a = availabilityFixture as unknown as Availability;
const c = catalogueFixture as unknown as Catalogue;

describe('letterMarks', () => {
    it('follows the spec rule', () => {
        expect(
            letterMarks(['Netflix', 'Max', 'Prime Video', 'Hulu', 'Disney+', 'Paramount+', 'Peacock', 'Apple TV+']),
        ).toEqual(['N', 'M', 'P', 'H', 'D', 'P+', 'Pe', 'A']);
    });
});

describe('regions', () => {
    it('sorts regions by name', () => {
        expect(regionOptions(a)).toEqual([
            { code: 'CA', name: 'Canada' },
            { code: 'GB', name: 'United Kingdom' },
            { code: 'US', name: 'United States' },
        ]);
    });

    it('defaults from the time zone before the language', () => {
        // An iPhone set to English (US) in the UK: the time zone says where they are.
        expect(defaultRegion(a, { timeZone: 'Europe/London', languages: ['en-US'] })).toBe('GB');
        expect(defaultRegion(a, { timeZone: 'America/New_York', languages: ['en-GB'] })).toBe('US');
        expect(defaultRegion(a, { timeZone: 'America/Toronto', languages: ['en-US'] })).toBe('CA');
    });

    it('falls back to the languages, in order, when the time zone gives no region', () => {
        // Germany isn't in the fixture, so Berlin gives nothing and en-US wins.
        expect(defaultRegion(a, { timeZone: 'Europe/Berlin', languages: ['en-US'] })).toBe('US');
        expect(defaultRegion(a, { timeZone: 'Etc/UTC', languages: ['fr-FR', 'en-GB'] })).toBe('GB');
        expect(defaultRegion(a, { timeZone: 'Not/AZone', languages: ['en-gb'] })).toBe('GB');
        expect(defaultRegion(a, { languages: ['zh-Hant-US'] })).toBe('US');
        expect(defaultRegion(a, { languages: ['not a tag', 'en-GB'] })).toBe('GB');
    });

    it('gives null with nothing to go on', () => {
        expect(defaultRegion(a, { languages: ['fr-FR', 'en'] })).toBeNull();
        expect(defaultRegion(a, { languages: [] })).toBeNull();
    });
});

describe('zoneCountry', () => {
    it('maps zones from zone.tab, plus the old names some browsers report', () => {
        expect(zoneCountry('America/Toronto')).toBe('CA');
        expect(zoneCountry('America/St_Johns')).toBe('CA');
        expect(zoneCountry('America/Montreal')).toBe('CA');
        expect(zoneCountry('Asia/Calcutta')).toBe('IN');
        expect(zoneCountry('Europe/London')).toBe('GB');
        expect(zoneCountry('Etc/UTC')).toBeNull();
        expect(zoneCountry('toString')).toBeNull();
    });
});

describe('serviceGrid', () => {
    it('gives the US list in order and the rest', () => {
        expect(serviceGrid(a, 'US')).toEqual({ grid: a.regions.US.services, rest: ['bbc-iplayer', 'cbc-gem', 'crave'] });
    });

    it('gives GB its 4, with the other 7 sorted by name', () => {
        const { grid, rest } = serviceGrid(a, 'GB');
        expect(grid).toEqual(['netflix', 'bbc-iplayer', 'prime-video', 'disney-plus']);
        expect(rest).toEqual(['apple-tv-plus', 'cbc-gem', 'crave', 'hulu', 'max', 'paramount-plus', 'peacock']);
    });

    it('has no rest when the region lists everything', () => {
        const all: Availability = {
            ...a,
            regions: { XX: { name: 'Everywhere', services: Object.keys(a.services) } },
        };
        expect(serviceGrid(all, 'XX').rest).toEqual([]);
    });
});

describe('cleaning', () => {
    it('drops tropes the catalogue no longer has', () => {
        expect(cleanTerms({ 99999: 'include' }, c.terms.tropes)).toEqual({});
        expect(cleanTerms({ 101: 'exclude', 99999: 'include' }, c.terms.tropes)).toEqual({ 101: 'exclude' });
    });

    it('drops genres the catalogue no longer has, with the same helper', () => {
        expect(cleanTerms({ 301: 'include', 99999: 'exclude' }, c.terms.genres)).toEqual({ 301: 'include' });
    });

    it('knows whether the catalogue has any Black-star shows', () => {
        expect(hasAntiShows(c)).toBe(true);
        expect(hasAntiShows({ ...c, shows: c.shows.filter((s) => s.star !== 'anti') })).toBe(false);
    });

    it('drops services the data no longer has', () => {
        expect(cleanServices(['netflix', 'gone'], a, 'US')).toEqual(['netflix']);
        expect(cleanServices('all', a, 'US')).toEqual([]);
    });
});

describe('termList and search', () => {
    it('sorts tropes by name', () => {
        expect(termList(c.terms.tropes).map((t) => t.name)).toEqual([
            'Coming out stories',
            'Law enforcement',
            'Period drama',
            'Queers died',
            'Sex workers',
        ]);
    });

    it('ignores case and accents', () => {
        expect(matchesSearch('Ça va', 'ca')).toBe(true);
        expect(matchesSearch('Ça va', 'CA V')).toBe(true);
        expect(matchesSearch('Ça va', 'xyz')).toBe(false);
    });
});

describe('tmdbLanguage', () => {
    it('is en-US until a country is chosen', () => {
        expect(tmdbLanguage(null, ['fr-CA'])).toBe('en-US');
    });

    it('joins the phone\'s first language to the chosen country', () => {
        expect(tmdbLanguage('CA', ['en-US'])).toBe('en-CA');
        expect(tmdbLanguage('CA', ['fr-FR', 'en-US'])).toBe('fr-CA');
        expect(tmdbLanguage('DE', ['de-DE'])).toBe('de-DE');
        expect(tmdbLanguage('GB', ['zh-Hant-TW'])).toBe('zh-GB');
    });

    it('falls back to English when no language can be read', () => {
        expect(tmdbLanguage('CA', [])).toBe('en-CA');
        expect(tmdbLanguage('CA', ['not a tag'])).toBe('en-CA');
    });
});
