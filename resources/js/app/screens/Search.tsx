import { useEffect, useRef, useState } from 'react';
import type { Settings } from '../../store';
import { loadAvailability, loadCatalogue, OfflineError, onDataUpdated } from '../data';
import { Alert } from '../design';
import { useReport } from '../errors';
import { BottomNav } from '../results/BottomNav';
import { BackIcon } from '../results/icons';
import { useMarks } from '../results/marks';
import { leaveSearch, navigate, SHOW_FROM_SEARCH } from '../router';
import { TitleSearch } from '../search/TitleSearch';
import type { Availability, Catalogue } from '../types';

/** The query kept in this screen's own history entry, so Back from a show brings it back. */
function savedQuery(): string {
    const q = (history.state as { search?: { query?: unknown } } | null)?.search?.query;
    return typeof q === 'string' ? q : '';
}

export function Search({ settings }: { settings: Settings }) {
    const report = useReport();
    const marks = useMarks();
    // Read once, on mount.
    const [initial] = useState(savedQuery);
    const [query, setQuery] = useState(initial);
    const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
    /** null until it loads, and if it can't: results still show without streaming. */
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

    const onQuery = (q: string) => {
        setQuery(q);
        // Kept beside `from`, which says where Back goes.
        history.replaceState({ ...((history.state as object | null) ?? {}), search: { query: q } }, '', location.pathname);
    };

    return (
        <main className="lw-app-settings lw-app-has-nav">
            <header className="lw-app-show__top">
                <a
                    href="/"
                    className="lw-app-show__back"
                    aria-label="Back to your shows"
                    onClick={(e) => {
                        e.preventDefault();
                        leaveSearch();
                    }}
                >
                    <BackIcon />
                </a>
                <h1 className="lw-app-home__title">Search</h1>
            </header>

            {catalogue ? (
                <TitleSearch
                    catalogue={catalogue}
                    availability={availability}
                    settings={settings}
                    marks={marks}
                    query={query}
                    onQuery={onQuery}
                    onPick={(show) => navigate({ name: 'show', id: show.id }, { state: SHOW_FROM_SEARCH })}
                    // Coming Back with results showing shouldn't put the keyboard over them.
                    autoFocus={initial === ''}
                />
            ) : offline ? (
                <Alert tone="warning" label="Offline">
                    You're offline, and the show list hasn't downloaded yet. Connect once to see your shows.
                </Alert>
            ) : null}

            <BottomNav current="search" />
        </main>
    );
}
