import { describe, expect, it } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import type { Availability, Catalogue } from '../types';
import {
    cleanServices,
    cleanTropes,
    defaultRegion,
    letterMarks,
    matchesSearch,
    regionOptions,
    serviceGrid,
    tropeList,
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
            { code: 'GB', name: 'United Kingdom' },
            { code: 'US', name: 'United States' },
        ]);
    });

    it('defaults from the language when the region exists', () => {
        expect(defaultRegion(a, 'en-GB')).toBe('GB');
        expect(defaultRegion(a, 'fr-FR')).toBeNull();
        expect(defaultRegion(a, 'en')).toBeNull();
    });
});

describe('serviceGrid', () => {
    it('gives the US list in order and the rest', () => {
        expect(serviceGrid(a, 'US')).toEqual({ grid: a.regions.US.services, rest: ['bbc-iplayer'] });
    });

    it('gives GB its 4, with the other 5 sorted by name', () => {
        const { grid, rest } = serviceGrid(a, 'GB');
        expect(grid).toEqual(['netflix', 'bbc-iplayer', 'prime-video', 'disney-plus']);
        expect(rest).toEqual(['apple-tv-plus', 'hulu', 'max', 'paramount-plus', 'peacock']);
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
        expect(cleanTropes({ 99999: 'include' }, c)).toEqual({});
        expect(cleanTropes({ 101: 'exclude', 99999: 'include' }, c)).toEqual({ 101: 'exclude' });
    });

    it('drops services the data no longer has', () => {
        expect(cleanServices(['netflix', 'gone'], a, 'US')).toEqual(['netflix']);
        expect(cleanServices('all', a, 'US')).toEqual([]);
    });
});

describe('tropeList and search', () => {
    it('sorts tropes by name', () => {
        expect(tropeList(c).map((t) => t.name)).toEqual([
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
