import { useEffect, useRef, useState } from 'react';
import { loadAvailability, loadCatalogue, OfflineError, onDataUpdated } from '../data';
import { useReport } from '../errors';
import { useMarks, type Marks } from '../results/marks';
import type { Availability, Catalogue } from '../types';

export interface TonightData {
    catalogue: Catalogue | null;
    /** null until it loads, and if it can't. */
    availability: Availability | null;
    /** null until the device has answered. */
    marks: Marks | null;
    /** Offline with no show list yet. */
    offline: boolean;
}

/** What Tonight and its lists read: the catalogue and availability, kept current, and the device's marks. */
export function useTonightData(): TonightData {
    const report = useReport();
    const marks = useMarks();
    const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
    const [availability, setAvailability] = useState<Availability | null>(null);
    const [offline, setOffline] = useState(false);
    const live = useRef(true);

    useEffect(() => {
        live.current = true;
        const catalogueNow = () =>
            loadCatalogue().then(
                (r) => {
                    if (!live.current) return;
                    setOffline(false);
                    setCatalogue(r.data);
                },
                (e) => {
                    if (!live.current) return;
                    // Offline with a list already showing: keep it.
                    if (e instanceof OfflineError) setOffline(true);
                    else report(e);
                },
            );
        const availabilityNow = () =>
            loadAvailability().then(
                (r) => live.current && setAvailability(r.data),
                (e) => {
                    if (live.current && !(e instanceof OfflineError)) report(e);
                },
            );
        void catalogueNow();
        void availabilityNow();
        const stop = onDataUpdated((route) => void (route === '/api/shows' ? catalogueNow() : availabilityNow()));
        return () => {
            live.current = false;
            stop();
        };
    }, [report]);

    return { catalogue, availability, marks, offline };
}
