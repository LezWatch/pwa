import { deleteServerRatings, getIdentity } from '../store';
import type { Availability, Catalogue } from './types';

type DataRoute = '/api/shows' | '/api/availability';

/** The network failed (no signal, and the worker had nothing cached). */
export class OfflineError extends Error {
    constructor() {
        super('You are offline.');
        this.name = 'OfflineError';
    }
}

// The app's data requests; the ratings service has its own, in store/ratings.ts.
// Bare GETs: nothing is added to the URL, headers or body.
async function load<T>(route: DataRoute): Promise<{ data: T; fromCache: boolean }> {
    let res: Response;
    try {
        res = await fetch(route);
    } catch {
        throw new OfflineError();
    }
    if (!res.ok) throw new Error(`Could not load ${route} (status ${res.status}).`);
    return { data: (await res.json()) as T, fromCache: res.headers.get('X-LWTV-Cache') === 'hit' };
}

export const loadCatalogue = () => load<Catalogue>('/api/shows');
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
