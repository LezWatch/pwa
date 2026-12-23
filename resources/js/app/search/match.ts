// Title and term search over the catalogue on the phone. Nothing typed here leaves the device.
import { byName } from '../results/filter';
import type { Catalogue, Show } from '../types';

export type TermKind = 'trope' | 'genre' | 'network';

/** How a term-only result is labeled: "Trope: Vampires". */
export const TERM_LABEL: Record<TermKind, string> = { trope: 'Trope', genre: 'Genre', network: 'Network' };

/** The term lists searched, in the order a show's matched term is picked from. */
const KINDS: ReadonlyArray<{ kind: TermKind; key: 'tropes' | 'genres' | 'stations' }> = [
    { kind: 'trope', key: 'tropes' },
    { kind: 'genre', key: 'genres' },
    { kind: 'network', key: 'stations' },
];

/** Query words shorter than this only match the start of a word. */
const MIDDLE_MIN = 3;

export interface SearchHit {
    show: Show;
    tier: 0 | 1 | 2 | 3 | 4;
    /** Only on term-only hits (tiers 3 and 4). */
    term?: { kind: TermKind; name: string };
}

interface Words {
    /** The words, joined by single spaces, for tier 0. */
    joined: string;
    /** Every word, with the parts of joined words added. */
    words: string[];
}

interface PreparedTerm {
    kind: TermKind;
    name: string;
    words: string[];
}

interface PreparedShow {
    show: Show;
    title: Words;
    terms: PreparedTerm[];
}

/** Built once per catalogue by `prepareSearch`. */
export interface PreparedSearch {
    readonly shows: readonly PreparedShow[];
}

/** Lowercase with accents gone. */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();

/** Apostrophes, hyphens and periods between two letters or digits join them into one word. */
const JOINER = /(?<=[\p{L}\p{N}])['’\-.](?=[\p{L}\p{N}])/gu;
const JOINS = new RegExp(JOINER.source, 'u');
const BREAK = /[^\p{L}\p{N}]+/u;

/** The query form: words with inside-word punctuation joined. */
export function normalize(s: string): string[] {
    return fold(s).replace(JOINER, '').split(BREAK).filter(Boolean);
}

/** The searched form: as `normalize`, plus each part of a joined word as a word of its own. */
function searchable(s: string): Words {
    const words = normalize(s);
    // Split on breaks other than the joining marks, so a joined word is still whole here.
    const parts = fold(s)
        .split(/[^\p{L}\p{N}'’\-.]+/u)
        .filter(Boolean)
        .flatMap((w) => (JOINS.test(w) ? w.split(/['’\-.]/) : []));
    // One-letter parts ("t" from "Don't", "s" from "Grey's") would make single letters match widely.
    return { joined: words.join(' '), words: [...new Set([...words, ...parts.filter((p) => p.length > 1)])] };
}

export function prepareSearch(c: Catalogue): PreparedSearch {
    const names = new Map<string, string[]>();
    const termWords = (key: string, id: number, name: string) => {
        const k = `${key}:${id}`;
        let w = names.get(k);
        if (!w) names.set(k, (w = searchable(name).words));
        return w;
    };
    const shows = c.shows.map((show) => {
        const terms: PreparedTerm[] = [];
        for (const { kind, key } of KINDS) {
            for (const id of show[key]) {
                const term = c.terms[key][id];
                if (term) terms.push({ kind, name: term.name, words: termWords(key, id, term.name) });
            }
        }
        return { show, title: searchable(show.title), terms };
    });
    return { shows };
}

/** 'start' when every query word starts a word, 'middle' when one needed a middle match, else null. */
function matchWords(query: string[], words: string[]): 'start' | 'middle' | null {
    let middle = false;
    for (const q of query) {
        if (words.some((w) => w.startsWith(q))) continue;
        if (q.length >= MIDDLE_MIN && words.some((w) => w.includes(q))) {
            middle = true;
            continue;
        }
        return null;
    }
    return middle ? 'middle' : 'start';
}

function bestHit(p: PreparedShow, query: string[], joined: string): SearchHit | null {
    const title = matchWords(query, p.title.words);
    if (title) {
        const tier = p.title.joined.startsWith(joined) ? 0 : title === 'start' ? 1 : 2;
        return { show: p.show, tier };
    }
    let middle: PreparedTerm | null = null;
    for (const t of p.terms) {
        const m = matchWords(query, t.words);
        if (m === 'start') return { show: p.show, tier: 3, term: { kind: t.kind, name: t.name } };
        if (m === 'middle' && !middle) middle = t;
    }
    return middle ? { show: p.show, tier: 4, term: { kind: middle.kind, name: middle.name } } : null;
}

/** Every matching show, best tier first, then by name, then by id. An empty query gives none. */
export function searchShows(p: PreparedSearch, query: string): SearchHit[] {
    const words = normalize(query);
    if (words.length === 0) return [];
    const joined = words.join(' ');
    const hits: SearchHit[] = [];
    for (const s of p.shows) {
        const hit = bestHit(s, words, joined);
        if (hit) hits.push(hit);
    }
    return hits.sort((x, y) => x.tier - y.tier || byName.compare(x.show.title, y.show.title) || x.show.id - y.show.id);
}
