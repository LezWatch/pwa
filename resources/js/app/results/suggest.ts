import type { Settings } from '../../store';
import type { Availability, Catalogue } from '../types';
import { byName, filterShows, showServices } from './filter';

export type Suggestion =
    | { kind: 'services'; label: 'Add more streaming services'; added: number }
    | { kind: 'patch'; label: string; patch: Partial<Settings>; added: number };

/** 'queer-death': only the death switch hides the shows. It is pointed to, never turned off for the person. */
export type EmptyReason = 'tropes' | 'filters' | 'no-shows-on-services' | 'queer-death';

export interface Empty {
    reason: EmptyReason;
    suggestions: Suggestion[];
}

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

function joinNames(names: string[]): string {
    return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * What would add shows when nothing matches. Call only when filterShows is empty,
 * so each suggestion's `added` is the count with that one loosening.
 * Never touches hideQueerDeath or showAnti.
 */
export function nothingMatches(c: Catalogue, a: Availability, s: Settings): Empty {
    const known = (id: string) => id in c.terms.tropes;
    const count = (patch: Partial<Settings>) => filterShows(c, a, { ...s, ...patch }).length;

    const servicesAdd = s.services === 'all' ? 0 : count({ services: 'all' });
    const services: Suggestion[] = servicesAdd > 0 ? [{ kind: 'services', label: 'Add more streaming services', added: servicesAdd }] : [];

    if (!c.shows.some((show) => showServices(show, a, s).length > 0)) {
        return { reason: 'no-shows-on-services', suggestions: services };
    }

    const entries = Object.entries(s.tropes).filter(([id]) => known(id));
    const included = entries.some(([, choice]) => choice === 'include');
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

    if (included) {
        patch('Clear included tropes', {
            tropes: Object.fromEntries(entries.filter(([, choice]) => choice === 'exclude')) as Settings['tropes'],
        });
    }

    entries
        .filter(([, choice]) => choice === 'exclude')
        .sort(([x], [y]) => byName.compare(c.terms.tropes[x].name, c.terms.tropes[y].name))
        .forEach(([id]) => {
            const { [Number(id)]: _removed, ...rest } = s.tropes;
            patch(`Stop excluding ${c.terms.tropes[id].name}`, { tropes: rest });
        });

    const suggestions = candidates.sort((x, y) => y.added - x.added).slice(0, MAX_SUGGESTIONS);
    if (suggestions.length === 0 && s.hideQueerDeath && count({ hideQueerDeath: false }) > 0) {
        return { reason: 'queer-death', suggestions };
    }
    return { reason: included ? 'tropes' : 'filters', suggestions };
}
