import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import { noteFeature, resetFilters, saveSettings, type Settings } from '../../store';
import { loadAvailability, loadCatalogue, OfflineError, onDataUpdated } from '../data';
import { Alert, Button } from '../design';
import { useReport } from '../errors';
import { BottomNav } from '../results/BottomNav';
import { ChipRow } from '../results/ChipRow';
import { FilterSheet, type SheetPage, type TermPage } from '../results/FilterSheet';
import { filterShows, hiddenCount, regionKnown } from '../results/filter';
import { FilterSummary } from '../results/FilterSummary';
import { HidingLine } from '../results/HidingLine';
import { NO_MARKS, showMark, useMarks, type Marks } from '../results/marks';
import { cardText, chips, countLabel, filterSummary, headerLine, RATED_ONLY_NOTE } from '../results/labels';
import { FACES } from '../rating/faces';
import { NothingMatches } from '../results/NothingMatches';
import { SearchIcon } from '../results/icons';
import { ShowCard } from '../results/ShowCard';
import { nothingMatches, type Suggestion } from '../results/suggest';
import { navigate, SEARCH_FROM_LIST } from '../router';
import { useInstallPrompt } from '../setup/finish';
import { useUpdateReady } from '../sw-register';
import type { Availability, Catalogue } from '../types';

/** Cards rendered at first, and added by each "Show more". */
const PAGE = 40;

type DataRoute = Parameters<Parameters<typeof onDataUpdated>[0]>[0];

interface Data {
    catalogue: Catalogue;
    availability: Availability;
    /** Per file, so reloading one doesn't clear the other's flag. */
    catalogueCached: boolean;
    availabilityCached: boolean;
}

/** The sheet's entry, on its main page or a sub-page. */
const sheetEntry = () => (history.state as { sheet?: string } | null)?.sheet === 'filters';
/** A sub-page's entry, `{ sheet: 'filters', page: 'genres' | 'tropes' }`, pushed over the sheet's own. */
const pageEntry = () => {
    const page = (history.state as { page?: unknown } | null)?.page;
    return sheetEntry() && (page === 'genres' || page === 'tropes');
};
/** Filters tapped on another screen: open the sheet once the list is here. */
const filtersAsked = () => (history.state as { openFilters?: boolean } | null)?.openFilters === true;

/** Where the list was when a show was opened from it, kept in the list's own history entry. */
interface Place {
    shown: number;
    scrollY: number;
    /** The card opened, to focus on the way back. None when Search was opened instead. */
    showId?: number;
}

function savedPlace(): Place | null {
    const p = (history.state as { list?: Partial<Place> } | null)?.list;
    if (!p) return null;
    const { shown, scrollY, showId } = p;
    if (!Number.isSafeInteger(shown) || !Number.isFinite(scrollY)) return null;
    if (showId !== undefined && !Number.isSafeInteger(showId)) return null;
    const place: Place = { shown: Math.max(PAGE, shown as number), scrollY: Math.max(0, scrollY as number) };
    if (showId !== undefined) place.showId = showId as number;
    return place;
}

/** This device's face for a show, or null when it has none. */
function ratingFace(marks: Marks, id: number) {
    const value = marks.ratings.get(id)?.value;
    return FACES.find((f) => f.value === value) ?? null;
}

export function Home({ settings: initial }: { settings: Settings }) {
    const report = useReport();
    const { canInstall, install } = useInstallPrompt();
    const update = useUpdateReady();
    /** This device's marks, read once per visit for every card. */
    const marks = useMarks();

    // App re-renders with its old read after a popstate, so the prop only seeds this.
    const [settings, setSettings] = useState(initial);
    const [data, setData] = useState<Data | null>(null);
    const [offline, setOffline] = useState(false);
    const [sheetOpen, setSheetOpen] = useState(false);
    const [sheetPage, setSheetPage] = useState<SheetPage>('main');
    /** Read once: coming Back from a show puts the list where it was. */
    const place = useRef<Place | null | undefined>(undefined);
    if (place.current === undefined) place.current = savedPlace();
    const [shown, setShown] = useState(place.current?.shown ?? PAGE);

    const live = useRef(true);
    const loadedRef = useRef(false);
    const sheetOpenRef = useRef(false);
    const applying = useRef(false);
    const goingBack = useRef(false);
    /** A sub-page is showing, over the entry it pushed. */
    const onSubPage = useRef(false);
    const opener = useRef<HTMLElement | null>(null);
    const main = useRef<HTMLElement>(null);
    /** Everything on Home but the sheet. */
    const page = useRef<HTMLDivElement>(null);
    const count = useRef<HTMLParagraphElement>(null);
    const cardList = useRef<HTMLDivElement>(null);
    /** Index of the first card a "Show more" added, to focus once it renders. */
    const firstAdded = useRef<number | null>(null);
    const pending = useRef(new Set<DataRoute>());
    const openWhenLoaded = useRef(filtersAsked());

    const loadAll = useCallback(() => {
        Promise.all([loadCatalogue(), loadAvailability()]).then(
            ([c, a]) => {
                if (!live.current) return;
                loadedRef.current = true;
                setOffline(false);
                setData({
                    catalogue: c.data,
                    availability: a.data,
                    catalogueCached: c.fromCache,
                    availabilityCached: a.fromCache,
                });
            },
            (e) => {
                if (!live.current) return;
                // A Filters tap from another screen that found no list is spent, not kept for later.
                openWhenLoaded.current = false;
                if (e instanceof OfflineError) setOffline(true);
                else report(e);
            },
        );
    }, [report]);

    const reload = useCallback(
        (route: DataRoute) => {
            if (!loadedRef.current) {
                loadAll();
                return;
            }
            const done = (patch: Partial<Data>) => live.current && setData((d) => (d ? { ...d, ...patch } : d));
            const failed = (e: unknown) => {
                // Offline now: keep the list already on screen.
                if (live.current && !(e instanceof OfflineError)) report(e);
            };
            if (route === '/api/shows') {
                loadCatalogue().then((r) => done({ catalogue: r.data, catalogueCached: r.fromCache }), failed);
            } else {
                loadAvailability().then((r) => done({ availability: r.data, availabilityCached: r.fromCache }), failed);
            }
        },
        [loadAll, report],
    );

    useEffect(() => {
        live.current = true;
        // A reload with the sheet open leaves its entry behind; drop it. So is the ask from
        // another screen, so Back from the sheet doesn't land on it and open the sheet again.
        // A saved place is spent once read, so a reload starts at the top.
        // A reload on a sub-page has the sheet's entry behind it too: step back onto that one,
        // which the popstate handler below then clears, so neither is left to land on.
        if (pageEntry()) history.back();
        else if (sheetEntry() || filtersAsked() || place.current) history.replaceState(null, '', location.pathname);
        loadAll();
        return () => {
            live.current = false;
        };
    }, [loadAll]);

    // Hold updates while the sheet is open, so the list doesn't change under the person's finger.
    useEffect(
        () =>
            onDataUpdated((route) => {
                if (sheetOpenRef.current) pending.current.add(route);
                else reload(route);
            }),
        [reload],
    );

    const finishClose = useCallback(() => {
        if (!sheetOpenRef.current) return;
        sheetOpenRef.current = false;
        goingBack.current = false;
        onSubPage.current = false;
        setSheetOpen(false);
        setSheetPage('main');
        const routes = [...pending.current];
        pending.current.clear();
        routes.forEach(reload);
    }, [reload]);

    useEffect(() => {
        const onPop = () => {
            if (sheetOpenRef.current) {
                // Our own back() may land on a stale sheet entry (left by Back then Forward): close anyway.
                if (goingBack.current || !sheetEntry()) finishClose();
                // Forward onto a sub-page entry left from before isn't a way in: step back off it.
                else if (pageEntry()) {
                    if (!onSubPage.current) history.back();
                }
                // Back from a sub-page lands on the sheet's own entry: the main page, draft kept.
                else {
                    onSubPage.current = false;
                    setSheetPage('main');
                }
            }
            // With the sheet closed, a sheet entry is stale; clear it so the next back() can't land on it.
            if (!sheetOpenRef.current && sheetEntry()) history.replaceState(null, '', location.pathname);
        };
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, [finishClose]);

    // Some screen readers ignore aria-modal, so the page behind the sheet is inert while it is open.
    // A layout effect, so inert is gone before the effect below moves focus back to the opener.
    useLayoutEffect(() => {
        page.current?.toggleAttribute('inert', sheetOpen);
    }, [sheetOpen]);

    // Focus goes back to whatever opened the sheet.
    useEffect(() => {
        if (sheetOpen || !opener.current) return;
        // The opening chip may be gone after an apply; the Filters chip is always first.
        const target = opener.current.isConnected
            ? opener.current
            : main.current?.querySelector<HTMLElement>('.lw-app-chips button');
        target?.focus();
        opener.current = null;
    }, [sheetOpen]);

    // New filters start the list from the top. Not on the first run: that would undo a restored place.
    const firstSettings = useRef(true);
    useEffect(() => {
        if (firstSettings.current) {
            firstSettings.current = false;
            return;
        }
        setShown(PAGE);
    }, [settings]);

    /** Saves the list's place in its own entry, before the show's entry is pushed. */
    const keepPlace = (showId?: number) => {
        const list: Place = { shown, scrollY: window.scrollY };
        if (showId !== undefined) list.showId = showId;
        history.replaceState({ list }, '', location.pathname);
    };

    const search = useRef<HTMLAnchorElement>(null);
    const openSearch = (e: MouseEvent<HTMLAnchorElement>) => {
        // A new tab or window is the browser's to open.
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        keepPlace();
        navigate({ name: 'search' }, { state: SEARCH_FROM_LIST });
    };

    // "Show more" may unmount itself on the last page; focus the first card it added.
    useEffect(() => {
        if (firstAdded.current === null) return;
        // Each card is a link, so it takes focus as it is.
        const card = cardList.current?.children[firstAdded.current] as HTMLElement | undefined;
        firstAdded.current = null;
        card?.focus();
    }, [shown]);

    const showMore = () => {
        firstAdded.current = shown;
        setShown((n) => n + PAGE);
    };

    const openSheet = (from: HTMLElement) => {
        if (!data || sheetOpenRef.current) return;
        opener.current = from;
        history.pushState({ sheet: 'filters' }, '', location.pathname);
        sheetOpenRef.current = true;
        onSubPage.current = false;
        setSheetPage('main');
        setSheetOpen(true);
    };

    const openPage = (p: TermPage) => {
        if (!sheetOpenRef.current || onSubPage.current || goingBack.current) return;
        history.pushState({ sheet: 'filters', page: p }, '', location.pathname);
        onSubPage.current = true;
        setSheetPage(p);
    };

    /** "Filters" or Escape on a sub-page: the same as Back. */
    const backToMain = () => {
        if (!onSubPage.current || goingBack.current) return;
        // Shown at once; the popstate that follows finds the main page already there.
        onSubPage.current = false;
        setSheetPage('main');
        if (pageEntry()) history.back();
    };

    useEffect(() => {
        if (!data || !openWhenLoaded.current) return;
        openWhenLoaded.current = false;
        const filters = main.current?.querySelector<HTMLElement>('.lw-app-nav button');
        if (filters) openSheet(filters);
        // Runs on the first data only: openSheet reads refs, and the ask is cleared above.
    }, [data]);

    // Drop the sheet's own entries when they are there; otherwise going back would leave Home.
    // From a sub-page that is two entries, so Back afterwards doesn't reopen the sheet.
    const closeSheet = () => {
        if (goingBack.current) return;
        if (sheetEntry()) {
            goingBack.current = true;
            // Not when "Filters" was just tapped: its back() is still on the way.
            if (onSubPage.current && pageEntry()) history.go(-2);
            else history.back();
        } else {
            finishClose();
        }
    };

    const onApply = async (draft: Settings) => {
        applying.current = true;
        try {
            const next = await saveSettings(draft);
            void noteFeature('filters');
            setSettings(next);
            closeSheet();
        } catch (e) {
            report(e);
            throw e;
        } finally {
            applying.current = false;
        }
    };

    // Every caller changes a filter or the sort, so a save is the usage counts' `filters` flag.
    const save = (p: Promise<Settings>, then?: () => void) =>
        p
            .then((next) => {
                void noteFeature('filters');
                if (!live.current) return;
                setSettings(next);
                then?.();
            })
            .catch(report);

    // The tapped suggestion or Reset goes away when the list returns; the count line stays.
    const focusCount = () => count.current?.focus();

    const onSuggestion = (s: Suggestion) => {
        if (s.kind === 'services') navigate({ name: 'setup', step: 1 });
        else void save(saveSettings(s.patch), focusCount);
    };

    // Not for me always hides, so the list waits for this device's marks, or hidden shows would flash by.
    const marksPending = marks === null;
    const ratedOnly = settings.ratedOnly;
    const filterMarks = marks ?? NO_MARKS;
    const results = useMemo(
        () => (data ? filterShows(data.catalogue, data.availability, settings, filterMarks) : []),
        [data, settings, filterMarks],
    );
    const hidden = useMemo(
        () => (data ? hiddenCount(data.catalogue, data.availability, settings, filterMarks) : 0),
        [data, settings, filterMarks],
    );
    const known = data ? regionKnown(data.availability, settings) : false;
    const empty = useMemo(
        () =>
            data && known && !ratedOnly && !marksPending && results.length === 0
                ? nothingMatches(data.catalogue, data.availability, settings, filterMarks)
                : null,
        [data, known, ratedOnly, marksPending, results, settings, filterMarks],
    );

    // Before paint, so the list doesn't flash at the top first.
    useLayoutEffect(() => {
        const p = place.current;
        // Not until the cards are there: the list waits for the marks too.
        if (!data || marksPending || !p) return;
        place.current = null;
        // Back from a show focuses its card; Back from Search, the search button.
        const target =
            p.showId === undefined ? search.current : cardList.current?.querySelector<HTMLElement>(`[data-show-id="${p.showId}"]`);
        target?.focus({ preventScroll: true });
        window.scrollTo(0, p.scrollY);
    }, [data, marksPending]);

    return (
        <main className="lw-app-home lw-app-has-nav" ref={main}>
            <div className="lw-app-home__page" ref={page}>
                <header className="lw-app-home__top">
                    <img className="lw-app-home__logo" src={logo} alt="LezWatch.TV" />
                    <div className="lw-app-home__heading">
                        <h1 className="lw-app-home__title">Your Shows</h1>
                        {data ? <p className="lw-app-home__sub">{headerLine(data.availability, settings)}</p> : null}
                    </div>
                    <a className="lw-app-home__search" href="/search" aria-label="Search shows" ref={search} onClick={openSearch}>
                        <SearchIcon />
                    </a>
                </header>

                {update.ready ? (
                    <Alert tone="info">
                        A new version is ready. <Button onClick={update.reload}>Reload</Button>
                    </Alert>
                ) : null}
                {canInstall ? <Button onClick={() => void install()}>Install LezWatch.TV</Button> : null}

                {offline ? (
                    <Alert tone="warning" label="Offline">
                        You're offline, and the show list hasn't downloaded yet. Connect once to see your shows.
                    </Alert>
                ) : null}

                {data ? (
                    <>
                        <ChipRow
                            chips={chips(data.catalogue, settings)}
                            onOpen={openSheet}
                            onRemove={(patch) => void save(saveSettings(patch), focusCount)}
                        />
                        {ratedOnly ? (
                            <p className="lw-app-home__note">{RATED_ONLY_NOTE}</p>
                        ) : (
                            <>
                                <FilterSummary summary={filterSummary(data.catalogue, settings)} />
                                <HidingLine
                                    settings={settings}
                                    hidden={marksPending ? null : hidden}
                                    onChange={(patch) => void save(saveSettings(patch))}
                                />
                            </>
                        )}

                        {!known && !ratedOnly ? (
                            <section className="lw-app-home__choose">
                                <p>Choose your country to see shows.</p>
                                <Button onClick={() => navigate({ name: 'setup', step: 1 })}>Choose your country</Button>
                            </section>
                        ) : marksPending ? null : (
                            <>
                                {/* One live region for the list and B3, so emptying or refilling is announced. */}
                                <p className="lw-app-home__count" aria-live="polite" tabIndex={-1} ref={count}>
                                    {countLabel(results.length)}
                                </p>
                                {data.catalogueCached || data.availabilityCached ? (
                                    <p className="lw-app-home__note">Showing the last saved list.</p>
                                ) : null}
                                {ratedOnly && results.length === 0 ? (
                                    <section className="lw-app-home__choose">
                                        <p>You haven't rated any shows yet. Mark a show as watched, then rate it from its page.</p>
                                        <Button onClick={() => void save(saveSettings({ ratedOnly: false }), focusCount)}>
                                            Show all your shows
                                        </Button>
                                    </section>
                                ) : empty ? (
                                    <NothingMatches
                                        empty={empty}
                                        regionName={data.availability.regions[settings.region as string].name}
                                        onSuggestion={onSuggestion}
                                        onReset={() => void save(resetFilters(), focusCount)}
                                    />
                                ) : (
                                    <>
                                        <div className="lw-app-cards" ref={cardList}>
                                            {results.slice(0, shown).map((r) => (
                                                <ShowCard
                                                    key={r.show.id}
                                                    id={r.show.id}
                                                    onOpen={() => keepPlace(r.show.id)}
                                                    title={r.show.title}
                                                    text={cardText(r, data.catalogue, data.availability, settings)}
                                                    mark={showMark(marks, r.show.id)}
                                                    rating={ratedOnly ? ratingFace(filterMarks, r.show.id) : null}
                                                />
                                            ))}
                                        </div>
                                        {shown < results.length ? (
                                            <div className="lw-app-home__more">
                                                <Button onClick={showMore}>Show more</Button>
                                            </div>
                                        ) : null}
                                    </>
                                )}
                            </>
                        )}
                    </>
                ) : null}

                <BottomNav current="shows" onFilters={openSheet} filtersDisabled={!data} />
            </div>

            {sheetOpen && data ? (
                <FilterSheet
                    catalogue={data.catalogue}
                    availability={data.availability}
                    settings={settings}
                    marks={filterMarks}
                    page={sheetPage}
                    onApply={onApply}
                    onClose={() => {
                        // A close during the save could trigger a second history.back() and leave Home.
                        if (!applying.current) closeSheet();
                    }}
                    onPage={openPage}
                    onBack={() => {
                        if (!applying.current) backToMain();
                    }}
                />
            ) : null}
        </main>
    );
}
