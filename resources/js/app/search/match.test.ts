import { describe, expect, it } from 'vitest';
import type { Show } from '../types';
import { normalize, prepareSearch, searchShows, TERM_LABEL } from './match';
import { catalogue, show } from './test-helpers';

const TERMS = {
    tropes: { 1: 'Vampires', 4: 'Martial arts', 5: 'Hidden identity', 6: 'Hospital' },
    genres: { 2: 'Comedy' },
    stations: { 3: 'HBO' },
};

function titles(shows: Show[], query: string): string[] {
    return searchShows(prepareSearch(catalogue(shows, TERMS)), query).map((h) => h.show.title);
}

describe('normalize', () => {
    it('drops accents and case', () => {
        expect(normalize('Amélie')).toEqual(['amelie']);
    });
    it('joins words across inside-word apostrophes, hyphens and periods', () => {
        expect(normalize("Don't Stop")).toEqual(['dont', 'stop']);
        expect(normalize('The X-Files')).toEqual(['the', 'xfiles']);
        expect(normalize('Mr. Robot')).toEqual(['mr', 'robot']);
    });
    it('breaks words on any other punctuation', () => {
        expect(normalize('Carmilla: The Movie')).toEqual(['carmilla', 'the', 'movie']);
    });
    it('gives nothing for punctuation and spaces alone', () => {
        expect(normalize("  - ' ")).toEqual([]);
    });
});

describe('searchShows', () => {
    it('ignores accents and case', () => {
        expect(titles([show('Amélie')], 'AMELIE')).toEqual(['Amélie']);
    });

    it('joins inside-word punctuation, and keeps the parts as words in titles', () => {
        const shows = [show("Don't Stop"), show('The X-Files')];
        expect(titles(shows, 'dont')).toEqual(["Don't Stop"]);
        expect(titles(shows, 'xfiles')).toEqual(['The X-Files']);
        expect(titles(shows, 'x files')).toEqual(['The X-Files']);
        expect(titles(shows, 'files')).toEqual(['The X-Files']);
    });

    it('makes each part of a joined title word a start match', () => {
        const p = prepareSearch(catalogue([show('The X-Files'), show("Grey's Anatomy")]));
        expect(searchShows(p, 'files').map((h) => [h.show.title, h.tier])).toEqual([['The X-Files', 1]]);
        expect(searchShows(p, 'grey anatomy').map((h) => [h.show.title, h.tier])).toEqual([["Grey's Anatomy", 1]]);
    });

    it("doesn't make one-letter parts into words", () => {
        const p = prepareSearch(catalogue([show("Don't Go"), show("Grey's Anatomy"), show('X-Files')]));
        expect(searchShows(p, 't')).toEqual([]);
        expect(searchShows(p, 's')).toEqual([]);
        // "x" still starts the joined word "xfiles".
        expect(searchShows(p, 'x').map((h) => h.show.title)).toEqual(['X-Files']);
    });

    it('matches words in any order', () => {
        expect(titles([show('The L Word'), show('Lost')], 'word l')).toEqual(['The L Word']);
    });

    it('counts middle matches only from 3 characters', () => {
        const p = prepareSearch(catalogue([show('Supergirl')]));
        expect(searchShows(p, 'girl').map((h) => h.tier)).toEqual([2]);
        expect(searchShows(p, 'gi')).toEqual([]);
    });

    it('puts the tiers in order, titles above term-only matches', () => {
        const c = catalogue(
            [
                show('Cowboys', { genres: [8] }),
                show('Zed', { tropes: [7] }),
                show('Supergirl'),
                show('Gossip Girl'),
                show('Girls Club'),
            ],
            { tropes: { 7: 'Girl power' }, genres: { 8: 'Cowgirl western' } },
        );
        const hits = searchShows(prepareSearch(c), 'girl');
        expect(hits.map((h) => h.show.title)).toEqual(['Girls Club', 'Gossip Girl', 'Supergirl', 'Zed', 'Cowboys']);
        expect(hits.map((h) => h.tier)).toEqual([0, 1, 2, 3, 4]);
    });

    it('orders by name inside a tier, then by id', () => {
        const a = show('Girl A', { id: 9001 });
        const b = show('girl b', { id: 9002 });
        const twin1 = show('Girl Z', { id: 9004 });
        const twin2 = show('Girl Z', { id: 9003 });
        const hits = searchShows(prepareSearch(catalogue([b, twin1, a, twin2])), 'girl');
        expect(hits.map((h) => h.show.id)).toEqual([9001, 9002, 9003, 9004]);
    });

    it("doesn't split the query across the title and a term", () => {
        expect(titles([show('Carmilla', { tropes: [1] })], 'carmilla vampires')).toEqual([]);
    });

    it('gives the first matching term, by kind, then by the show’s id order', () => {
        const hits = searchShows(
            prepareSearch(catalogue([show('Zed', { tropes: [999, 6, 5], stations: [3] })], TERMS)),
            'h',
        );
        expect(hits).toHaveLength(1);
        expect(hits[0].tier).toBe(3);
        expect(hits[0].term).toEqual({ kind: 'trope', name: 'Hospital' });
    });

    it('labels networks and genres', () => {
        const hits = searchShows(prepareSearch(catalogue([show('Zed', { stations: [3] }), show('Yo', { genres: [2] })], TERMS)), 'hbo');
        expect(hits[0].term).toEqual({ kind: 'network', name: 'HBO' });
        expect(TERM_LABEL).toEqual({ trope: 'Trope', genre: 'Genre', network: 'Network' });
    });

    it('gives title hits no term', () => {
        const hits = searchShows(prepareSearch(catalogue([show('Vampire Academy', { tropes: [1] })], TERMS)), 'vamp');
        expect(hits[0].tier).toBe(0);
        expect(hits[0].term).toBeUndefined();
    });

    it('gives nothing for an empty or punctuation-only query', () => {
        const shows = [show('Lost')];
        expect(titles(shows, '')).toEqual([]);
        expect(titles(shows, "  - ' ")).toEqual([]);
    });
});
