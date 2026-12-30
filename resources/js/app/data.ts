import { deleteServerRatings, getIdentity } from '../store';
import type { Availability, Catalogue, Show, TropeCategory, TropeTerm } from './types';

type DataRoute = '/api/shows' | '/api/availability';

/** The network failed (no signal, and the worker had nothing cached). */
export class OfflineError extends Error {
    constructor() {
        super('You are offline.');
        this.name = 'OfflineError';
    }
}

/** The server answered, but not with a catalogue or availability the app can read. */
export class CatalogueError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CatalogueError';
    }
}

// The app's data requests; the ratings service and the usage counts have their own, in
// store/ratings.ts and store/usage.ts. Bare GETs: nothing is added to the URL, headers or body.
async function load<T>(route: DataRoute): Promise<{ data: T; fromCache: boolean }> {
    let res: Response;
    try {
        res = await fetch(route);
    } catch {
        throw new OfflineError();
    }
    if (!res.ok) throw new CatalogueError(`Could not load ${route} (status ${res.status}).`);
    let data: T;
    try {
        data = (await res.json()) as T;
    } catch {
        throw new CatalogueError(`Could not read ${route}.`);
    }
    return { data, fromCache: res.headers.get('X-LWTV-Cache') === 'hit' };
}

/**
 * Fills in show fields an older catalogue lacks: one cached on the phone before the
 * server had them, or synced before WordPress sent them (lwtv-underscores#792, #828).
 * A missing `we_love` is false and a missing `seasons` is null, as is a value
 * that isn't a bool or a positive whole number. A missing `added` is null, as is
 * one that isn't a string a date can be read from.
 *
 * Catalogues cached before 1.2.0 have no `airing` list and no trope `category`: a
 * missing list is empty, and a missing or unknown category is `na`.
 */
export function withShowDefaults(catalogue: Catalogue): Catalogue {
    if (!Array.isArray(catalogue?.shows)) return catalogue;
    const shows = catalogue.shows.map((show: Show) => {
        const seasons: unknown = show.seasons;
        const added: unknown = show.added;
        return {
            ...show,
            added: typeof added === 'string' && !Number.isNaN(Date.parse(added)) ? added : null,
            we_love: show.we_love === true,
            seasons: typeof seasons === 'number' && Number.isInteger(seasons) && seasons > 0 ? seasons : null,
        };
    });
    const airing = Array.isArray(catalogue.airing) ? catalogue.airing : [];
    const tropes = catalogue.terms?.tropes;
    if (!tropes) return { ...catalogue, shows, airing };
    const withCategories: Record<string, TropeTerm> = {};
    for (const [id, term] of Object.entries(tropes)) {
        const category: unknown = term.category;
        withCategories[id] = {
            ...term,
            category: TROPE_CATEGORIES.includes(category as TropeCategory) ? (category as TropeCategory) : 'na',
        };
    }
    return { ...catalogue, shows, airing, terms: { ...catalogue.terms, tropes: withCategories } };
}

const TROPE_CATEGORIES: readonly TropeCategory[] = ['good', 'maybe', 'bad', 'ploy', 'na'];

export const loadCatalogue = () =>
    load<Catalogue>('/api/shows').then((r) => ({ ...r, data: withShowDefaults(r.data) }));
export const loadAvailability = () => load<Availability>('/api/availability');

/** Calls back when the service worker has fetched a newer copy of a route. Returns an unsubscribe. */
export function onDataUpdated(cb: (route: DataRoute) => void): () => void {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return () => {};
    const sw = navigator.serviceWorker;
    const handler = (e: MessageEvent) => {
        const m = e.data;
        if (m && m.type === 'data-updated' && (m.route === '/api/shows' || m.route === '/api/availability')) {
            cb(m.route);
        }
    };
    sw.addEventListener('message', handler);
    return () => sw.removeEventListener('message', handler);
}

/**
 * Asks the server to delete this device's ratings and key, before "Delete my data"
 * wipes the device. With no key on this device there is nothing on the server, so
 * it resolves at once and sends nothing. Otherwise it sends the signed DELETE
 * (5-second timeout) and rejects with its RatingsApiError on failure, in which case
 * the device must not be wiped unless the person chooses that.
 */
export async function deleteServerData(): Promise<void> {
    const identity = await getIdentity();
    if (!identity) return;
    await deleteServerRatings(identity);
}
