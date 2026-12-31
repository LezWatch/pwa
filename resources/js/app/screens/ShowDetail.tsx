import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import {
    getIdentity,
    getRating,
    isHidden,
    isLiked,
    isOnWatchList,
    isWatched,
    noteFeature,
    RatingsApiError,
    setHidden,
    setLiked,
    setOnWatchList,
    setWatched,
    withdrawRating,
    type RatingValue,
    type Settings,
} from '../../store';
import { loadAvailability, loadCatalogue, OfflineError } from '../data';
import { Alert, Badge, ScoreMeter } from '../design';
import { useReport } from '../errors';
import { faceOf } from '../rating/faces';
import { RateSheet } from '../rating/RateSheet';
import { BottomNav } from '../results/BottomNav';
import { showServices } from '../results/filter';
import { BackIcon, BookmarkIcon, CheckIcon, LoveIcon, SkullIcon, StarFillIcon, ThumbsUpIcon, WatchedIcon } from '../results/icons';
import { cardText, WE_LOVE_LABEL, type CardText } from '../results/labels';
import { markLabel, useMarks } from '../results/marks';
import { ViewerScore } from '../results/ViewerScore';
import { backFromShow, navigate, parseRoute, SHOW_FROM_SEARCH, SHOW_FROM_SIMILAR, SHOW_FROM_TONIGHT } from '../router';
import { MoreLikeThis } from '../similar/MoreLikeThis';
import type { Availability, Catalogue, Show } from '../types';
import { lezwatchUrl, ShowLink } from './showLink';

type State =
    | { kind: 'loading' }
    | { kind: 'offline' }
    | { kind: 'missing' }
    | {
          kind: 'found';
          title: string;
          score: number | null;
          text: CardText;
          url: string | null;
          catalogue: Catalogue;
          availability: Availability;
      };

/** Where More like this left this page, kept in its own history entry so Back can return to it. */
interface SimilarPlace {
    scrollY: number;
    showId: number;
}

/** What this page's history entry says, read once on mount. */
function readEntry(): { from: unknown; title: string | null; path: string | null; similar: SimilarPlace | null; rate: boolean } {
    const state = history.state as {
        from?: unknown;
        title?: unknown;
        path?: unknown;
        similar?: Partial<SimilarPlace>;
        rate?: unknown;
    } | null;
    const similar = state?.similar;
    return {
        from: state?.from,
        title: typeof state?.title === 'string' ? state.title : null,
        // Only a path to one of this app's screens: it becomes the back link's href.
        path: typeof state?.path === 'string' && parseRoute(state.path) ? state.path : null,
        similar: typeof similar?.scrollY === 'number' && typeof similar.showId === 'number' ? { scrollY: similar.scrollY, showId: similar.showId } : null,
        // Opened from a Rate it link (This week's On air cards): focus goes to the rating control.
        rate: state?.rate === true,
    };
}

/**
 * Un-marks a show as watched. A rated show's vote comes back off the server first, so the
 * score never counts a rating this device no longer holds. Only then does the device forget
 * the watch and the rating. No key on this device means nothing was ever sent.
 */
async function unwatch(id: number, rated: boolean): Promise<void> {
    if (rated) {
        const identity = await getIdentity();
        if (identity) await withdrawRating(identity, id);
    }
    await setWatched(id, false);
}

/** C1: one show, its LWTV score, the viewer score, this device's marks, and the way into C2. */
export function ShowDetail({ id, settings }: { id: number; settings: Settings }) {
    const report = useReport();
    const [state, setState] = useState<State>({ kind: 'loading' });
    // null until the device has answered, so a button never shows the wrong state first.
    const [watched, setWatchedState] = useState<boolean | null>(null);
    const [liked, setLikedState] = useState<boolean | null>(null);
    const [hidden, setHiddenState] = useState<boolean | null>(null);
    const [watchListed, setWatchListed] = useState<boolean | null>(null);
    const [rating, setRatingState] = useState<RatingValue | null>(null);
    // True once this show's own marks have answered, or failed: its buttons are drawn by then.
    const [ownRead, setOwnRead] = useState(false);
    const [sheetOpen, setSheetOpen] = useState(false);
    const [watchError, setWatchError] = useState<string | null>(null);
    const [listError, setListError] = useState<string | null>(null);
    const saving = useRef(false);
    const page = useRef<HTMLElement>(null);
    const rateButton = useRef<HTMLButtonElement>(null);
    const similarHeading = useRef<HTMLHeadingElement>(null);
    // Watched, rated and Not for me for every show, for More like this's filters. This page's own
    // marks are read on their own above, so its buttons don't wait on the whole list.
    const marks = useMarks();
    // Read once: the page's own entry says where it was opened from, and where it was left.
    const [entry] = useState(readEntry);
    const restore = useRef(entry.similar);
    const rateOnArrival = useRef(entry.rate);
    const hideButton = useRef<HTMLButtonElement>(null);

    // A flag for the usage counts, if they're on: a show's page was opened, never which.
    useEffect(() => {
        void noteFeature('show');
    }, []);

    useEffect(() => {
        let live = true;
        Promise.all([loadCatalogue(), loadAvailability()]).then(
            ([c, a]) => {
                if (!live) return;
                const show = c.data.shows.find((s) => s.id === id);
                if (!show) {
                    setState({ kind: 'missing' });
                    return;
                }
                const services = showServices(show, a.data, settings);
                setState({
                    kind: 'found',
                    title: show.title,
                    score: show.lwtv_score,
                    text: cardText({ show, services }, c.data, a.data, settings),
                    url: lezwatchUrl(show.url),
                    catalogue: c.data,
                    availability: a.data,
                });
            },
            (e) => {
                if (!live) return;
                if (e instanceof OfflineError) setState({ kind: 'offline' });
                else report(e);
            },
        );
        Promise.all([isWatched(id), getRating(id), isLiked(id), isHidden(id), isOnWatchList(id)]).then(
            ([w, r, l, h, wl]) => {
                if (!live) return;
                setWatchedState(w);
                setRatingState(r);
                setLikedState(l);
                setHiddenState(h);
                setWatchListed(wl);
                setOwnRead(true);
            },
            (e) => {
                if (!live) return;
                report(e);
                setOwnRead(true);
            },
        );
        return () => {
            live = false;
        };
    }, [id, settings, report]);

    // One save at a time, so a double click can't change anything twice. `then` shows what the
    // store's rules did, without reading it back.
    // `failed` takes an error the caller shows itself; anything else is reported.
    const save = (write: () => Promise<void>, then: () => void, failed?: (e: unknown) => void) => {
        if (saving.current) return;
        saving.current = true;
        setWatchError(null);
        setListError(null);
        write()
            .then(then)
            .catch((e) => {
                if (failed) failed(e);
                // Still watched and still rated: nothing changed on the server or the device.
                else if (e instanceof RatingsApiError) {
                    setWatchError(
                        "We couldn't take back your rating, so this show is still marked as watched. Check your connection and try again.",
                    );
                } else report(e);
            })
            .finally(() => {
                saving.current = false;
            });
    };

    const toggle = () => {
        if (watched === null) return;
        const next = !watched;
        save(
            () => (next ? setWatched(id, true) : unwatch(id, rating !== null)),
            () => {
                setWatchedState(next);
                if (next) void noteFeature('watched');
                else {
                    setRatingState(null);
                    setLikedState(false);
                }
            },
        );
    };

    // Liked and Not for me stay on this device: neither is sent or counted.
    const toggleLiked = () => {
        if (liked === null) return;
        const next = !liked;
        save(
            () => setLiked(id, next),
            () => {
                setLikedState(next);
                if (!next) return;
                setWatchedState(true);
                setHiddenState(false);
            },
        );
    };

    const toggleHidden = () => {
        if (hidden === null) return;
        const next = !hidden;
        save(
            () => setHidden(id, next),
            () => {
                setHiddenState(next);
                if (!next) return;
                setLikedState(false);
                setWatchListed(false);
            },
        );
    };

    // The watch list stays on this device too. Adding clears Not for me; it never touches Watched,
    // Liked or the rating. It's the one write here with nothing to report: the device just said no.
    const toggleWatchList = () => {
        if (watchListed === null) return;
        const next = !watchListed;
        save(
            () => setOnWatchList(id, next),
            () => {
                setWatchListed(next);
                if (next) setHiddenState(false);
            },
            () => setListError("We couldn't change your watch list on this device. Try again."),
        );
    };

    const closeSheet = useCallback(() => setSheetOpen(false), []);

    // Some screen readers ignore aria-modal, so the page behind the sheet is inert while it is open.
    useLayoutEffect(() => {
        page.current?.toggleAttribute('inert', sheetOpen);
    }, [sheetOpen]);

    // Focus goes back to Rate this show when the sheet closes, or to Mark as watched if that's gone.
    const wasOpen = useRef(false);
    useEffect(() => {
        if (sheetOpen) {
            wasOpen.current = true;
            return;
        }
        if (!wasOpen.current) return;
        wasOpen.current = false;
        (rateButton.current ?? page.current?.querySelector<HTMLElement>('.lw-app-watch'))?.focus();
    }, [sheetOpen]);

    const back = (e: MouseEvent) => {
        // A new tab or window is the browser's to open.
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        backFromShow();
    };
    // Opened from Tonight or one of its lists, the way back is named for that screen and links to it.
    const tonight = entry.from === SHOW_FROM_TONIGHT.from && entry.title !== null && entry.path !== null;
    const backName =
        (entry.from === SHOW_FROM_SIMILAR.from || tonight) && entry.title !== null
            ? `Back to ${entry.title}`
            : entry.from === SHOW_FROM_SEARCH.from
              ? 'Back to search'
              : 'Back to your shows';
    const backHref = tonight && entry.path !== null ? entry.path : '/shows';
    /** The offline and not-found buttons' text. */
    const backText = tonight ? backName : 'Back to your shows';

    // A suggested show opens at the top: `navigate` doesn't scroll, and the row was near the bottom.
    // An entry with a saved place is being come back to, so it's restored below instead.
    useLayoutEffect(() => {
        if (entry.from === SHOW_FROM_SIMILAR.from && !entry.similar) window.scrollTo(0, 0);
    }, [entry]);

    // Back from a show opened here: before paint, once the section and this show's own buttons (which
    // sit above it) can be drawn, return to the place and the row. If the row is gone (marked Not for me since), the heading, or the page with no section.
    useLayoutEffect(() => {
        const p = restore.current;
        if (!p || state.kind !== 'found' || !marks || !ownRead) return;
        restore.current = null;
        const target =
            page.current?.querySelector<HTMLElement>(`.lw-app-similar [data-show-id="${p.showId}"]`) ?? similarHeading.current ?? page.current;
        target?.focus({ preventScroll: true });
        window.scrollTo(0, p.scrollY);
        const { similar: _, ...rest } = (history.state ?? {}) as Record<string, unknown>;
        history.replaceState(rest, '', location.pathname);
    }, [state.kind, marks, ownRead]);

    // Opened by Rate it: once this show's own buttons are drawn, focus Rate this show, or Mark as watched
    // when it isn't watched (un-marked since), since that comes first. Once only: the flag leaves the entry, so coming
    // back to this page later doesn't move focus again.
    useLayoutEffect(() => {
        if (!rateOnArrival.current || state.kind !== 'found' || !ownRead) return;
        rateOnArrival.current = false;
        (rateButton.current ?? page.current?.querySelector<HTMLElement>('.lw-app-watch'))?.focus();
        const { rate: _, ...rest } = (history.state ?? {}) as Record<string, unknown>;
        history.replaceState(rest, '', location.pathname);
    }, [state.kind, ownRead]);

    const openSimilar = (show: Show) => {
        if (state.kind !== 'found') return;
        const place: SimilarPlace = { scrollY: window.scrollY, showId: show.id };
        history.replaceState({ ...(history.state ?? {}), similar: place }, '', location.pathname);
        navigate({ name: 'show', id: show.id }, { state: { ...SHOW_FROM_SIMILAR, title: state.title } });
    };
    // From this screen's own state, so it follows Mark as watched and the rate sheet at once.
    const mark = markLabel(watched === true, rating !== null);

    const backLink = (className: string, children: ReactNode) => (
        <a href={backHref} className={className} onClick={back} aria-label={backName}>
            {children}
        </a>
    );

    return (
        <>
            <main className="lw-app-show lw-app-has-nav" ref={page} tabIndex={-1}>
                <header className="lw-app-show__top">
                    {/* The offline and not-found states have their own, larger way back. */}
                    {state.kind === 'found' || state.kind === 'loading'
                        ? backLink('lw-app-show__back', <BackIcon />)
                        : null}
                    <img className="lw-app-home__logo" src={logo} alt="LezWatch.TV" />
                </header>

                {state.kind === 'offline' ? (
                    <>
                        <Alert tone="warning" label="Offline">
                            You're offline, and the show list hasn't downloaded yet. Connect once to see this show.
                        </Alert>
                        {backLink('lw-btn lw-btn--outline lw-app-show__wide', backText)}
                    </>
                ) : state.kind === 'missing' ? (
                    <section className="lw-app-show__missing">
                        <h1 className="lw-app-show__title">We can't find that show</h1>
                        <p>It isn't in the show list on this device. The link may be wrong, or the show was removed.</p>
                        {backLink('lw-btn lw-btn--outline lw-app-show__wide', backText)}
                    </section>
                ) : state.kind === 'found' ? (
                    <>
                        <div className="lw-app-show__heading">
                            <h1 className="lw-app-show__title">{state.title}</h1>
                            {/* The icons sit beside the name, outside the heading, so its name stays the title. */}
                            {state.text.star || state.text.weLove || state.text.death || mark ? (
                                <span className="lw-app-show__marks">
                                    {state.text.star ? (
                                        <StarFillIcon
                                            className={`lw-app-titlestar lw-app-titlestar--${state.text.star}`}
                                            label={state.text.starLabel}
                                        />
                                    ) : null}
                                    {state.text.weLove ? <LoveIcon className="lw-app-titlelove" label={WE_LOVE_LABEL} /> : null}
                                    {state.text.death ? (
                                        <SkullIcon className="lw-app-titledeath" label="A queer character dies" />
                                    ) : null}
                                    {mark ? <WatchedIcon className="lw-app-titlewatched" label={mark} /> : null}
                                </span>
                            ) : null}
                        </div>
                        <div className="lw-app-show__lines">
                            {state.text.meta || state.text.onAir ? (
                                <p className="lw-app-show__line">
                                    {state.text.meta}
                                    {state.text.onAir ? (
                                        <>
                                            {state.text.meta ? ' ' : null}
                                            <Badge tone="success">on-air</Badge>
                                        </>
                                    ) : null}
                                </p>
                            ) : null}
                            {[state.text.trope, state.text.service, state.text.hasWarning ? state.text.warning : '']
                                .filter((s) => s !== '')
                                .map((s) => (
                                    <p key={s} className="lw-app-show__line">
                                        {s}
                                    </p>
                                ))}
                        </div>

                        <section className="lw-app-show__score" aria-label="LWTV score">
                            <ScoreMeter score={state.score} label="LWTV score" />
                        </section>

                        <ViewerScore score={null} />

                        <div className="lw-app-show__actions">
                            {/* Only once the device has answered, like Liked it. It sits apart from Liked
                                and Not for me: you can follow a show before you've watched it. */}
                            {watchListed !== null ? (
                                <>
                                    <button
                                        type="button"
                                        className="lw-app-watchlist"
                                        aria-pressed={watchListed}
                                        onClick={toggleWatchList}
                                    >
                                        {watchListed ? <CheckIcon /> : <BookmarkIcon />}
                                        {watchListed ? 'On your watch list' : 'Add to watch list'}
                                    </button>
                                    <p className="lw-app-show__hint lw-app-show__hint--list">
                                        Your watch list shows come first on This week.
                                    </p>
                                    {listError ? (
                                        <Alert tone="danger" label="Not changed">
                                            {listError}
                                        </Alert>
                                    ) : null}
                                </>
                            ) : null}
                            <button
                                type="button"
                                className="lw-app-watch"
                                aria-pressed={watched === true}
                                disabled={watched === null}
                                onClick={toggle}
                            >
                                {watched ? <CheckIcon /> : null}
                                Mark as watched
                            </button>
                            {watched === false ? (
                                <p className="lw-app-show__hint">Mark this show as watched to rate it.</p>
                            ) : null}
                            {watchError ? (
                                <Alert tone="danger" label="Not changed">
                                    {watchError}
                                </Alert>
                            ) : null}
                            {watched ? (
                                <>
                                    <button
                                        type="button"
                                        className="lw-app-rate"
                                        ref={rateButton}
                                        onClick={() => setSheetOpen(true)}
                                    >
                                        {rating === null ? 'Rate this show' : 'Change your rating'}
                                    </button>
                                    {rating !== null ? (
                                        <RatedLine title={state.title} value={rating} />
                                    ) : null}
                                </>
                            ) : null}
                            {/* Only once the device has answered, so neither flashes the wrong state. */}
                            {liked !== null ? (
                                <div className="lw-app-show__prefs">
                                    {/* Once rated, the rating says whether the show is liked. */}
                                    {rating === null ? (
                                        <button
                                            type="button"
                                            className="lw-app-pref"
                                            aria-pressed={liked}
                                            onClick={toggleLiked}
                                        >
                                            {liked ? <CheckIcon /> : null}
                                            <ThumbsUpIcon />
                                            Liked it
                                        </button>
                                    ) : null}
                                    <button
                                        type="button"
                                        className="lw-app-pref"
                                        ref={hideButton}
                                        aria-pressed={hidden === true}
                                        onClick={toggleHidden}
                                    >
                                        {hidden ? <CheckIcon /> : null}
                                        Not for me
                                    </button>
                                </div>
                            ) : null}
                            {hidden ? (
                                <div className="lw-app-show__hidden">
                                    <p>You won't see this in suggestions or the show list.</p>
                                    <button
                                        type="button"
                                        className="lw-btn lw-btn--outline"
                                        onClick={() => {
                                            // This button goes away with the line.
                                            hideButton.current?.focus();
                                            toggleHidden();
                                        }}
                                    >
                                        Undo
                                    </button>
                                </div>
                            ) : null}
                        </div>

                        {marks ? (
                            <MoreLikeThis
                                showId={id}
                                catalogue={state.catalogue}
                                availability={state.availability}
                                settings={settings}
                                marks={marks}
                                onOpen={openSimilar}
                                headingRef={similarHeading}
                            />
                        ) : null}

                        {state.url ? <ShowLink href={state.url} /> : null}
                    </>
                ) : null}

                <BottomNav current="show" />
            </main>
            {sheetOpen && state.kind === 'found' ? (
                <RateSheet
                    showId={id}
                    title={state.title}
                    current={rating}
                    onSaved={(v) => {
                        setRatingState(v);
                        setLikedState(false);
                        setSheetOpen(false);
                    }}
                    onUnwatch={() => {
                        setSheetOpen(false);
                        toggle();
                    }}
                    onClose={closeSheet}
                />
            ) : null}
        </>
    );
}

/** "You rated The Lantern Years as Like", with the face. The face is hidden; the word carries it. */
function RatedLine({ title, value }: { title: string; value: RatingValue }) {
    const { word, Icon } = faceOf(value);
    return (
        <p className="lw-app-show__rated">
            You rated {title} as <Icon /> {word}
        </p>
    );
}
