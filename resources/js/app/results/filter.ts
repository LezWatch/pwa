import type { Settings } from '../../store';
import type { Availability, Catalogue, OfferType, Show } from '../types';

export interface Result {
    show: Show;
    /** The person's services the show streams on, in display order. */
    services: string[];
}

/** The offer types that count as streaming. Rent and buy never do. */
export const STREAMING_OFFERS: readonly OfferType[] = ['flatrate', 'free', 'ads'];

/** The one name order: case- and accent-blind, with numbers by value. */
export const byName = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/** False with no saved region, or one availability no longer has. Then nothing passes. */
export function regionKnown(a: Availability, s: Settings): boolean {
    return s.region !== null && s.region in a.regions;
}

/** The region's own service order first, then any others by name. */
export function orderServices(slugs: Iterable<string>, a: Availability, region: string): string[] {
    const regionOrder = a.regions[region]?.services ?? [];
    const rank = (slug: string) => {
        const i = regionOrder.indexOf(slug);
        return i === -1 ? Infinity : i;
    };
    const name = (slug: string) => a.services[slug]?.name ?? slug;
    return [...new Set(slugs)].sort((x, y) => {
        const rx = rank(x);
        const ry = rank(y);
        if (rx !== ry) return rx === Infinity ? 1 : ry === Infinity ? -1 : rx - ry;
        return byName.compare(name(x), name(y));
    });
}

/** The picked services the show streams on in the saved region, ordered. */
export function showServices(show: Show, a: Availability, s: Settings): string[] {
    if (!regionKnown(a, s)) return [];
    const region = s.region as string;
    const offers = a.shows[show.id]?.[region];
    if (!offers) return [];

    const found = new Set<string>();
    for (const type of STREAMING_OFFERS) {
        for (const providerId of offers[type] ?? []) {
            const service = a.providers[providerId]?.service;
            if (service && (s.services === 'all' || s.services.includes(service))) found.add(service);
        }
    }
    return orderServices(found, a, region);
}

/** Every filter except streaming. */
export function passesFilters(show: Show, s: Settings, c: Catalogue): boolean {
    const known = (id: number) => String(id) in c.terms.tropes;
    const chosen = Object.entries(s.tropes)
        .map(([id, choice]) => ({ id: Number(id), choice }))
        .filter(({ id }) => known(id));
    const included = chosen.filter((t) => t.choice === 'include').map((t) => t.id);
    const excluded = chosen.filter((t) => t.choice === 'exclude').map((t) => t.id);

    if (included.length > 0 && !show.tropes.some((t) => included.includes(t))) return false;
    if (show.tropes.some((t) => excluded.includes(t))) return false;

    if (s.hideQueerDeath && show.queer_death) return false;

    const hiddenTriggers: Record<Settings['triggers'], readonly string[]> = {
        'show-all': [],
        'hide-high': ['high'],
        'hide-med-high': ['med', 'high'],
        'hide-any': ['low', 'med', 'high'],
    };
    if (show.trigger !== null && hiddenTriggers[s.triggers].includes(show.trigger)) return false;

    // Black-star shows are opt-in by name, and then pass even when starsOnly is on.
    if (show.star === 'anti') return s.showAnti;
    if (s.starsOnly) return show.star !== null && s.starTiers.includes(show.star);
    return true;
}

/**
 * With `onAirFirst`, every on-air show comes before every show that isn't. Inside each group, and
 * always with it off: highest LezWatch score first, no score last, then title, then id.
 */
export function compareShows(x: Show, y: Show, onAirFirst: boolean): number {
    // On-air first only splits shows on opposite sides; a match falls through to the usual order.
    if (onAirFirst && x.on_air !== y.on_air) return x.on_air ? -1 : 1;

    if (x.lwtv_score !== y.lwtv_score) {
        if (x.lwtv_score === null) return 1;
        if (y.lwtv_score === null) return -1;
        return y.lwtv_score - x.lwtv_score;
    }
    return byName.compare(x.title, y.title) || x.id - y.id;
}

export function filterShows(c: Catalogue, a: Availability, s: Settings): Result[] {
    const results: Result[] = [];
    for (const show of c.shows) {
        const services = showServices(show, a, s);
        if (services.length > 0 && passesFilters(show, s, c)) results.push({ show, services });
    }
    return results.sort((x, y) => compareShows(x.show, y.show, s.onAirFirst));
}
