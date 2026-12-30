import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Settings } from '../../store';
import { loadAvailability, loadCatalogue, OfflineError, onDataUpdated } from '../data';
import { Alert } from '../design';
import { useReport } from '../errors';
import { BottomNav } from '../results/BottomNav';
import { BackIcon } from '../results/icons';
import { useMarks } from '../results/marks';
import { leaveSearch, navigate, SHOW_FROM_SEARCH } from '../router';
import { normalize } from '../search/match';
import { TitleSearch } from '../search/TitleSearch';
import type { Availability, Catalogue, Show } from '../types';

/**
 * What this screen keeps in its own history entry, so Back from a show brings it back: the query,
 * and once a show was opened, how many rows were showing, the scroll and the show to focus.
 */
interface Saved {
    query: string;
    place: { shown: number; scrollY: number; showId: number } | null;
}

function saved(): Saved {
    const s = (history.state as { search?: Record<string, unknown> } | null)?.search;
    const query = typeof s?.query === 'string' ? s.query : '';
    const { shown, scrollY, showId } = s ?? {};
    const place =
        Number.isSafeInteger(shown) && Number.isFinite(scrollY) && Number.isSafeInteger(showId)
            ? { shown: shown as number, scrollY: Math.max(0, scrollY as number), showId: showId as number }
            : null;
    return { query, place };
}

const entry = () => (history.state as object | null) ?? {};

export function Search({ settings }: { settings: Settings }) {
    const report = useReport();
    const marks = useMarks();
    // Read once, on mount.
    const [initial] = useState(saved);
    const place = useRef(initial.place);
    const [query, setQuery] = useState(initial.query);
    const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
    /** null until it loads, and if it can't: results still show without streaming. */
    const [availability, setAvailability] = useState<Availability | null>(null);
    const [offline, setOffline] = useState(false);
    const live = useRef(true);
    const main = useRef<HTMLElement>(null);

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

    // Before paint, once the rows are there: back where the person was, on the show they opened.
    useLayoutEffect(() => {
        const p = place.current;
        if (!catalogue || !p) return;
        place.current = null;
        main.current?.querySelector<HTMLElement>(`[data-show-id="${p.showId}"]`)?.focus({ preventScroll: true });
        window.scrollTo(0, p.scrollY);
    }, [catalogue]);

    // Kept beside `from`, which says where Back goes. A new query drops any saved place.
    const onQuery = (q: string) => {
        setQuery(q);
        history.replaceState({ ...entry(), search: { query: q } }, '', location.pathname);
    };

    const onPick = (show: Show, shown: number) => {
        history.replaceState({ ...entry(), search: { query, shown, scrollY: window.scrollY, showId: show.id } }, '', location.pathname);
        navigate({ name: 'show', id: show.id }, { state: SHOW_FROM_SEARCH });
    };

    return (
        <main className="lw-app-settings lw-app-has-nav" ref={main}>
            <header className="lw-app-show__top">
                <a
                    href="/shows"
                    className="lw-app-show__back"
                    aria-label="Back to your shows"
                    onClick={(e) => {
                        // A new tab or window is the browser's to open.
                        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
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
                    onPick={onPick}
                    initialShown={initial.place?.shown}
                    // Coming Back with results showing shouldn't put the keyboard over them.
                    autoFocus={normalize(initial.query).length === 0}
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
