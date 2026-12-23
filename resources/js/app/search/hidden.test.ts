import { describe, expect, it } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, type Settings } from '../../store';
import { filterShows, showServices } from '../results/filter';
import { NO_MARKS, type Marks } from '../results/marks';
import type { Availability, Catalogue } from '../types';
import { hiddenReason, REASON_TEXT, streamingNote } from './hidden';

const c = catalogueFixture as unknown as Catalogue;
const a = availabilityFixture as unknown as Availability;
const base: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: ['netflix'] };

const streaming = c.shows.filter((s) => showServices(s, a, base).length > 0);
const offServices = c.shows.filter((s) => showServices(s, a, base).length === 0);

function marks(p: Partial<Marks>): Marks {
    return { ...NO_MARKS, ...p };
}

/** Settings that exclude the first trope of `show`, so only filters hide it. */
const excluding = (tropeId: number): Settings => ({ ...base, tropes: { [tropeId]: 'exclude' } });

describe('hiddenReason', () => {
    it('needs the fixture to have shows both on and off the picked service', () => {
        expect(streaming.length).toBeGreaterThan(0);
        expect(offServices.length).toBeGreaterThan(0);
    });

    it('gives null for a show in the list', () => {
        expect(hiddenReason(streaming[0], c, a, base, NO_MARKS)).toBeNull();
    });

    it('says Not for me first, whatever else hides it', () => {
        const s = offServices[0];
        const m = marks({ hidden: new Set([s.id]) });
        expect(hiddenReason(s, c, a, excluding(s.tropes[0]), m)).toBe('not-for-me');
    });

    it('says services before filters', () => {
        const s = offServices[0];
        expect(hiddenReason(s, c, a, excluding(s.tropes[0]), NO_MARKS)).toBe('services');
    });

    it('says filters for a streaming show a filter hides', () => {
        const s = streaming[0];
        expect(hiddenReason(s, c, a, excluding(s.tropes[0]), NO_MARKS)).toBe('filters');
    });

    it('is null exactly for the shows filterShows returns, with ratedOnly off and on', () => {
        const rated = new Map([
            [offServices[0].id, { value: 4 as const, ratedAt: 1 }],
            [streaming[0].id, { value: 5 as const, ratedAt: 2 }],
        ]);
        const m = marks({ hidden: new Set([streaming[0].id]), rated: new Set(rated.keys()), ratings: rated });
        for (const ratedOnly of [false, true]) {
            const s = { ...excluding(streaming[streaming.length - 1].tropes[0]), ratedOnly };
            const listed = new Set(filterShows(c, a, s, m).map((r) => r.show.id));
            for (const show of c.shows) {
                expect([ratedOnly, show.id, hiddenReason(show, c, a, s, m) === null]).toEqual([ratedOnly, show.id, listed.has(show.id)]);
            }
        }
    });

    it('with ratedOnly, says not-rated for an unrated show and null for a rated Not-for-me one', () => {
        const s = { ...base, ratedOnly: true };
        const rated = new Map([[streaming[0].id, { value: 2 as const, ratedAt: 1 }]]);
        const m = marks({ hidden: new Set([streaming[0].id]), rated: new Set(rated.keys()), ratings: rated });
        expect(hiddenReason(streaming[0], c, a, s, m)).toBeNull();
        expect(hiddenReason(offServices[0], c, a, s, m)).toBe('not-rated');
    });

    it('skips the services step with no region or no availability', () => {
        const off = offServices[0];
        const noRegion = { ...base, region: null };
        expect(hiddenReason(off, c, a, noRegion, NO_MARKS)).toBeNull();
        expect(hiddenReason(off, c, null, base, NO_MARKS)).toBeNull();
        expect(hiddenReason(off, c, null, excluding(off.tropes[0]), NO_MARKS)).toBe('filters');
    });

    it('has the agreed copy', () => {
        expect(REASON_TEXT).toEqual({
            'not-for-me': 'Marked Not for me',
            services: 'Not on your services',
            filters: 'Hidden by your filters',
            'not-rated': 'Not rated: your list shows only rated shows',
        });
    });
});

describe('streamingNote', () => {
    it('is no-availability without availability, no-region without a known region, else null', () => {
        expect(streamingNote(null, base)).toBe('no-availability');
        expect(streamingNote(a, { ...base, region: null })).toBe('no-region');
        expect(streamingNote(a, { ...base, region: 'ZZ' })).toBe('no-region');
        expect(streamingNote(a, base)).toBeNull();
    });
});
