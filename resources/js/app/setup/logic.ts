import type { Settings } from '../../store';
import type { Availability, Catalogue, Term } from '../types';
import { zoneCountry } from './zones';

const byName = (x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name);

export function regionOptions(a: Availability): Array<{ code: string; name: string }> {
    return Object.entries(a.regions)
        .map(([code, r]) => ({ code, name: r.name }))
        .sort(byName);
}

export interface DeviceHints {
    timeZone?: string;
    languages: readonly string[];
}

/**
 * The time zone's country first, since streaming catalogues follow where the person is and
 * iOS reports the language setting (often en-US) whatever the region. Then each language's
 * region in order: en-GB gives GB. Only regions availability has count; otherwise null.
 */
function languageRegion(language: string): string | null {
    try {
        return new Intl.Locale(language).region ?? null;
    } catch {
        return null;
    }
}

export function defaultRegion(a: Availability, hints: DeviceHints): string | null {
    const has = (code: string | null | undefined): code is string =>
        !!code && Object.prototype.hasOwnProperty.call(a.regions, code);
    const fromZone = hints.timeZone ? zoneCountry(hints.timeZone) : null;
    if (has(fromZone)) return fromZone;
    for (const language of hints.languages) {
        const code = languageRegion(language);
        if (has(code)) return code;
    }
    return null;
}

/** The region's own list in its order, then every other top-level service by name. */
export function serviceGrid(a: Availability, region: string): { grid: string[]; rest: string[] } {
    const grid = (a.regions[region]?.services ?? []).filter((slug) => slug in a.services);
    const rest = Object.entries(a.services)
        .filter(([slug]) => !grid.includes(slug))
        .map(([slug, s]) => ({ slug, name: s.name }))
        .sort(byName)
        .map((s) => s.slug);
    return { grid, rest };
}

/** The first character, or two when it would repeat an earlier mark: first plus `+`, else the second letter. */
export function letterMarks(names: string[]): string[] {
    const marks: string[] = [];
    for (const name of names) {
        const chars = Array.from(name);
        let mark = chars[0] ?? '';
        if (marks.includes(mark)) {
            mark += name.endsWith('+') ? '+' : (chars[1] ?? '');
        }
        marks.push(mark);
    }
    return marks;
}

/** A term dictionary (tropes, genres) as id and name, by name. */
export function termList(dictionary: Record<string, Term>): Array<{ id: number; name: string }> {
    return Object.entries(dictionary)
        .map(([id, t]) => ({ id: Number(id), name: t.name }))
        .sort(byName);
}

/** `termList`, with included terms first, then excluded, then the rest, each by name. */
export function picksFirst(
    dictionary: Record<string, Term>,
    choices: Record<number, 'include' | 'exclude'>,
): Array<{ id: number; name: string }> {
    const rank = (id: number) => (choices[id] === 'include' ? 0 : choices[id] === 'exclude' ? 1 : 2);
    return termList(dictionary).sort((a, b) => rank(a.id) - rank(b.id) || byName(a, b));
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function matchesSearch(name: string, query: string): boolean {
    return fold(name).includes(fold(query.trim()));
}

/** Whether any show has a Black star. Without one, showAnti is saved as false. */
export function hasAntiShows(c: Catalogue): boolean {
    return c.shows.some((s) => s.star === 'anti');
}

/** Saved term choices (tropes, genres) without the ids the dictionary no longer has. */
export function cleanTerms(
    saved: Record<number, 'include' | 'exclude'>,
    dictionary: Record<string, Term>,
): Record<number, 'include' | 'exclude'> {
    const out: Record<number, 'include' | 'exclude'> = {};
    for (const [id, choice] of Object.entries(saved)) {
        if (id in dictionary) out[Number(id)] = choice;
    }
    return out;
}

/** Saved services the data still has; none when the region is gone or the saved value is 'all'. */
export function cleanServices(saved: Settings['services'], a: Availability, region: string | null): string[] {
    if (saved === 'all' || region === null || !(region in a.regions)) return [];
    return saved.filter((slug) => slug in a.services);
}

/**
 * TMDB's `language` for the credit link: the phone's first language with the chosen
 * country, like en-CA or fr-CA. en-US until a country is chosen; English when no
 * language can be read.
 */
export function tmdbLanguage(region: string | null, languages: readonly string[]): string {
    if (region === null) return 'en-US';
    let language = 'en';
    try {
        if (languages[0]) language = new Intl.Locale(languages[0]).language;
    } catch {
        // Not a language tag: keep English.
    }
    return `${language}-${region}`;
}
