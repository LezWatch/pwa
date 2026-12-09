import type { Settings } from '../../store';
import type { Availability, Catalogue } from '../types';
import { byName, filterShows, showServices } from './filter';
import { NO_MARKS, type Marks } from './marks';

export type Suggestion =
    | { kind: 'services'; label: 'Add more streaming services'; added: number }
    | { kind: 'patch'; label: string; patch: Partial<Settings>; added: number };

/**
 * 'included': genres or tropes are included, so a show needs one of them.
 * 'queer-death': only the death switch hides the shows. It is pointed to, never turned off for the person.
 */
export type EmptyReason = 'included' | 'filters' | 'no-shows-on-services' | 'queer-death';

/** Which term lists have an include, for the 'included' reason's text. */
export type IncludedLists = 'genres' | 'tropes' | 'both';

export interface Empty {
    reason: EmptyReason;
    suggestions: Suggestion[];
    /** Set only with the 'included' reason. */
    included?: IncludedLists;
}

type TermKind = 'genres' | 'tropes';

/** Strictest first. */
export const TRIGGER_LADDER: readonly Settings['triggers'][] = ['hide-any', 'hide-med-high', 'hide-high', 'show-all'];

const TRIGGER_LABELS: Partial<Record<Settings['triggers'], string>> = {
    'hide-med-high': 'Hide only Medium and High warnings',
    'hide-high': 'Hide only High warnings',
    'show-all': 'Show all warnings',
};

const ALL_TIERS: Settings['starTiers'] = ['gold', 'silver', 'bronze'];
const TIER_NAMES = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' } as const;
const MAX_SUGGESTIONS = 3;

export const UNHIDE_WATCHED = "Show shows I've watched";
export const UNHIDE_LOW_RATED = 'Show shows I rated Meh or lower';

function joinNames(names: string[]): string {
    return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * What would add shows when nothing matches. Call only when filterShows is empty,
 * so each suggestion's `added` is the count with that one loosening.
 * Never touches hideQueerDeath or showAnti. `marks` is the same device-only read the list used.
 */
export function nothingMatches(c: Catalogue, a: Availability, s: Settings, marks: Marks = NO_MARKS): Empty {
    const count = (patch: Partial<Settings>) => filterShows(c, a, { ...s, ...patch }, marks).length;

    const servicesAdd = s.services === 'all' ? 0 : count({ services: 'all' });
    const services: Suggestion[] = servicesAdd > 0 ? [{ kind: 'services', label: 'Add more streaming services', added: servicesAdd }] : [];

    if (!c.shows.some((show) => showServices(show, a, s).length > 0)) {
        return { reason: 'no-shows-on-services', suggestions: services };
    }

    const entries = (kind: TermKind) => Object.entries(s[kind]).filter(([id]) => id in c.terms[kind]);
    const includes = (kind: TermKind) => entries(kind).some(([, choice]) => choice === 'include');
    const includedGenres = includes('genres');
    const includedTropes = includes('tropes');
    const candidates: Suggestion[] = [...services];

    const patch = (label: string, change: Partial<Settings>) => {
        const added = count(change);
        if (added > 0) candidates.push({ kind: 'patch', label, patch: change, added });
    };

    for (const level of TRIGGER_LADDER.slice(TRIGGER_LADDER.indexOf(s.triggers) + 1)) {
        const added = count({ triggers: level });
        if (added > 0) {
            candidates.push({ kind: 'patch', label: TRIGGER_LABELS[level] as string, patch: { triggers: level }, added });
            break;
        }
    }

    if (s.starsOnly) {
        const missing = ALL_TIERS.filter((tier) => !s.starTiers.includes(tier));
        const before = candidates.length;
        if (missing.length > 0) {
            patch(`Include ${joinNames(missing.map((tier) => TIER_NAMES[tier]))} stars`, { starTiers: [...ALL_TIERS] });
        }
        if (candidates.length === before) patch('Show shows without a star', { starsOnly: false });
    }

    // The person's own marks: showing these again is a loosening like any other, not a safety filter.
    if (s.hideWatched) patch(UNHIDE_WATCHED, { hideWatched: false });
    if (s.hideLowRated) patch(UNHIDE_LOW_RATED, { hideLowRated: false });

    // Genres before tropes, so a tie in `added` keeps that order.
    for (const kind of ['genres', 'tropes'] as const) {
        const list = entries(kind);
        const change = (rest: Settings[TermKind]) => (kind === 'genres' ? { genres: rest } : { tropes: rest });
        if (includes(kind)) {
            patch(`Clear included ${kind}`, change(Object.fromEntries(list.filter(([, choice]) => choice === 'exclude')) as Settings[TermKind]));
        }
        list
            .filter(([, choice]) => choice === 'exclude')
            .sort(([x], [y]) => byName.compare(c.terms[kind][x].name, c.terms[kind][y].name))
            .forEach(([id]) => {
                const { [Number(id)]: _removed, ...rest } = s[kind];
                patch(`Stop excluding ${c.terms[kind][id].name}`, change(rest));
            });
    }

    const suggestions = candidates.sort((x, y) => y.added - x.added).slice(0, MAX_SUGGESTIONS);
    if (suggestions.length === 0 && s.hideQueerDeath && count({ hideQueerDeath: false }) > 0) {
        return { reason: 'queer-death', suggestions };
    }
    if (includedGenres || includedTropes) {
        const included: IncludedLists = includedGenres && includedTropes ? 'both' : includedGenres ? 'genres' : 'tropes';
        return { reason: 'included', suggestions, included };
    }
    return { reason: 'filters', suggestions };
}
