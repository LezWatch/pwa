import { defaultSettings, type Settings, type SortOrder } from '../../store';
import type { Availability, Catalogue, OfferType, Show, Term } from '../types';
import { NO_MARKS, type Marks } from './marks';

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

/**
 * One term list's rule, used for tropes and genres alike: with anything included the show
 * needs at least one of them, and any excluded term hides it. Ids the dictionary no longer
 * has are ignored.
 */
function passesTerms(has: number[], chosen: Record<number, 'include' | 'exclude'>, dictionary: Record<string, Term>): boolean {
    const included: number[] = [];
    const excluded: number[] = [];
    for (const [id, choice] of Object.entries(chosen)) {
        if (!(id in dictionary)) continue;
        (choice === 'include' ? included : excluded).push(Number(id));
    }
    if (included.length > 0 && !has.some((t) => included.includes(t))) return false;
    return !has.some((t) => excluded.includes(t));
}

/**
 * Every filter except streaming. Tropes and genres are checked apart, and a show must pass both.
 * Watched, rated and Not for me come from this device's own lists, so these filters never leave the phone.
 */
export function passesFilters(show: Show, s: Settings, c: Catalogue, marks: Marks = NO_MARKS): boolean {
    // Not a switch: Not for me always hides.
    if (marks.hidden.has(show.id)) return false;
    if (!passesTerms(show.tropes, s.tropes, c.terms.tropes)) return false;
    if (!passesTerms(show.genres, s.genres, c.terms.genres)) return false;

    if (s.hideQueerDeath && show.queer_death) return false;
    if (s.hideWatched && marks.watched.has(show.id)) return false;
    if (s.hideLowRated && marks.lowRated.has(show.id)) return false;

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

/** True once at least one show says when it reached LezWatch.TV (lwtv-underscores#828). */
export function hasAddedDates(c: Catalogue): boolean {
    return c.shows.some((s) => s.added !== null);
}

/**
 * The order the list actually uses. "Recently added" is offered only when the catalogue has
 * dates, so a saved setting or restored backup that asks for it before then gets the default.
 * The saved setting is left as it is, so it applies once dates arrive.
 */
export function listOrder(sort: SortOrder, c: Catalogue): SortOrder {
    return sort === 'recent' && !hasAddedDates(c) ? defaultSettings().sort : sort;
}

/** `added` as a time to compare, or null. Unreadable dates were already made null on load. */
function addedTime(show: Show): number | null {
    if (show.added === null) return null;
    const t = Date.parse(show.added);
    return Number.isNaN(t) ? null : t;
}

/**
 * Best match: highest LezWatch score first, no score last, then title, then id.
 * 'on-air' puts every on-air show before every show that isn't, then best match inside each group.
 * 'newest' and 'oldest' go by `year_start`, with no year last whichever way, then best match.
 * 'recent' goes by `added`, newest first, no date last, then best match.
 */
export function compareShows(x: Show, y: Show, sort: SortOrder): number {
    // On-air first only splits shows on opposite sides; a match falls through to the usual order.
    if (sort === 'on-air' && x.on_air !== y.on_air) return x.on_air ? -1 : 1;

    if (sort === 'recent') {
        const tx = addedTime(x);
        const ty = addedTime(y);
        if (tx !== ty) {
            if (tx === null) return 1;
            if (ty === null) return -1;
            return ty - tx;
        }
    }

    if ((sort === 'newest' || sort === 'oldest') && x.year_start !== y.year_start) {
        if (x.year_start === null) return 1;
        if (y.year_start === null) return -1;
        return sort === 'newest' ? y.year_start - x.year_start : x.year_start - y.year_start;
    }

    if (x.lwtv_score !== y.lwtv_score) {
        if (x.lwtv_score === null) return 1;
        if (y.lwtv_score === null) return -1;
        return y.lwtv_score - x.lwtv_score;
    }
    return byName.compare(x.title, y.title) || x.id - y.id;
}

/**
 * "Only shows I've rated": every show in the catalogue this device has rated, whatever the other
 * filters say, newest rating first, then by name. Services are still worked out, so a card can say
 * where it streams, but a show that streams nowhere the person picked stays in the list.
 */
export function ratedShows(c: Catalogue, a: Availability, s: Settings, marks: Marks): Result[] {
    const results: Result[] = [];
    for (const show of c.shows) {
        if (marks.ratings.has(show.id)) results.push({ show, services: showServices(show, a, s) });
    }
    const at = (r: Result) => marks.ratings.get(r.show.id)!.ratedAt;
    return results.sort((x, y) => at(y) - at(x) || byName.compare(x.show.title, y.show.title) || x.show.id - y.show.id);
}

/** `marks` is this device's own lists. Without them, nothing is hidden for them. */
export function filterShows(c: Catalogue, a: Availability, s: Settings, marks: Marks = NO_MARKS): Result[] {
    if (s.ratedOnly) return ratedShows(c, a, s, marks);
    const results: Result[] = [];
    for (const show of c.shows) {
        const services = showServices(show, a, s);
        if (services.length > 0 && passesFilters(show, s, c, marks)) results.push({ show, services });
    }
    const sort = listOrder(s.sort, c);
    return results.sort((x, y) => compareShows(x.show, y.show, sort));
}

/**
 * How many shows the list leaves out only because they're marked Not for me. 0 with
 * "Only shows I've rated" on, which lists them.
 */
export function hiddenCount(c: Catalogue, a: Availability, s: Settings, marks: Marks): number {
    if (s.ratedOnly) return 0;
    const unhidden: Marks = { ...marks, hidden: new Set() };
    return c.shows.filter(
        (show) => marks.hidden.has(show.id) && showServices(show, a, s).length > 0 && passesFilters(show, s, c, unhidden),
    ).length;
}
