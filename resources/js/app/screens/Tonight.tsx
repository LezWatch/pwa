import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { noteFeature, type Settings } from '../../store';
import { Alert } from '../design';
import { BottomNav, OPEN_FILTERS_STATE } from '../results/BottomNav';
import { ChevronIcon, DieIcon, MugIcon, SparkleIcon } from '../results/icons';
import { cardText, headerLine } from '../results/labels';
import { navigate, routePath, SHOW_FROM_TONIGHT, showFromTonight, type Route } from '../router';
import { airingDays, splitWeek, tonightDay, withTonight } from '../tonight/airing';
import { OnAir } from '../tonight/OnAir';
import { nextSurprise, rewatchShows, surprisePool } from '../tonight/picks';
import { SurpriseCard } from '../tonight/SurpriseCard';
import { useTonightData } from '../tonight/useTonightData';

type Surprise = { id: number; shown: number[] };

/**
 * What was tapped to leave, as its `data-opener` key: 'see' (the Surprise card), 'new' or
 * 'rewatch' (a choice), a Your shows row's `mine:<day>:<index>` or an Other shows row's
 * `air:<day>:<index>`, with `:rate` for that row's Rate it link. Not a show's id, since one show can be in the card and on several rows at once.
 */
type Opener = string;
const OPENER = /^(see|new|rewatch|(?:air|mine):\d{4}-\d{2}-\d{2}:\d{1,3}(?::rate)?)$/;

/**
 * What this screen keeps in its own history entry, so Back brings it back as it was left: the
 * Surprise card's pick and the picks already shown (null when it's closed), the scroll, and
 * what was tapped, to focus again.
 */
interface Saved {
    surprise: Surprise | null;
    scrollY: number;
    opener: Opener | null;
}

const ids = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => Number.isSafeInteger(n));

function saved(): Saved | null {
    const t = (history.state as { tonight?: Record<string, unknown> } | null)?.tonight;
    if (!t || !Number.isFinite(t.scrollY)) return null;
    const s = t.surprise as { id?: unknown; shown?: unknown } | null | undefined;
    const surprise = s && Number.isSafeInteger(s.id) && ids(s.shown) ? { id: s.id as number, shown: s.shown } : null;
    const o = t.opener;
    const opener = typeof o === 'string' && OPENER.test(o) ? o : null;
    return { surprise, scrollY: Math.max(0, t.scrollY as number), opener };
}

const SURPRISE_ID = 'lw-app-tonight-surprise';

/** Shows open with This week's name and path, for their back link. */
const OPEN_SHOW = showFromTonight({ name: 'tonight' });
/** The same, from a Rate it link: the show page focuses its rating control. */
const RATE_SHOW = { ...OPEN_SHOW, rate: true };

const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const entry = () => (history.state as object | null) ?? {};

/** A plain left click; a new tab or window is the browser's to open. */
const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

const num = (n: number) => n.toLocaleString('en-US');
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

function Choice({
    href,
    onClick,
    icon,
    tone,
    title,
    line,
    ...button
}: {
    href?: string;
    onClick(e: MouseEvent): void;
    icon: ReactNode;
    tone: 'new' | 'rewatch' | 'surprise';
    title: string;
    line: string | null;
    disabled?: boolean;
    'aria-expanded'?: boolean;
    'aria-controls'?: string;
}) {
    const inner = (
        <>
            <span className={`lw-app-tonight__icon lw-app-tonight__icon--${tone}`}>{icon}</span>
            <span className="lw-app-tonight__text">
                <span className="lw-app-tonight__title">{title}</span>
                {line ? <span className="lw-app-tonight__line">{line}</span> : null}
            </span>
        </>
    );
    return href ? (
        <a className="lw-app-tonight__choice" href={href} onClick={onClick} data-opener={tone}>
            {inner}
        </a>
    ) : (
        <button type="button" className="lw-app-tonight__choice" onClick={onClick} {...button}>
            {inner}
        </button>
    );
}

export function Tonight({ settings }: { settings: Settings }) {
    const { catalogue, availability, marks, offline } = useTonightData();
    // Read once, on mount: a fresh visit has none, so the card starts closed.
    const [initial] = useState(saved);
    const place = useRef(initial);
    const [open, setOpen] = useState(initial?.surprise != null);
    const [surprise, setSurprise] = useState<Surprise | null>(initial?.surprise ?? null);

    // Today, for On air's days and the rewatch year: moved on at local midnight, or when the
    // screen comes back into view on a later day.
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const refresh = () => setNow((prev) => (sameDay(prev, new Date()) ? prev : new Date()));
        const onVisible = () => {
            if (document.visibilityState === 'visible') refresh();
        };
        const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        // A second past, so a timer that fires a touch early still lands on the new day.
        const timer = setTimeout(refresh, midnight.getTime() - now.getTime() + 1000);
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [now]);

    const counts = useMemo(
        () =>
            catalogue && availability && marks
                ? {
                      liked: marks.liked.size,
                      rewatch: rewatchShows(catalogue, availability, settings, marks, now.getFullYear()).length,
                      pool: surprisePool(catalogue, availability, settings, marks),
                  }
                : null,
        [catalogue, availability, marks, settings, now],
    );
    const poolIds = useMemo(() => counts?.pool.map((r) => r.show.id) ?? [], [counts]);

    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const days = useMemo(
        () => (catalogue ? airingDays(catalogue, availability, settings, now, timeZone) : null),
        [catalogue, availability, settings, now, timeZone],
    );
    const week = useMemo(() => {
        if (!days) return null;
        const { yours, others } = splitWeek(days, marks, availability, settings);
        // Other shows starts at Tonight even when nothing airs today, so tomorrow isn't read as tonight.
        return { yours, others: withTonight(others, tonightDay(now, timeZone)) };
    }, [days, marks, availability, settings, now, timeZone]);

    // The screen as it is now, kept beside whatever else the entry holds just before leaving it,
    // for Back to bring back.
    const keep = (opener: Opener | null) => {
        const tonight: Saved = { surprise: open ? surprise : null, scrollY: window.scrollY, opener };
        history.replaceState({ ...entry(), tonight }, '', location.pathname);
    };

    const go =
        (route: Route, state: unknown, opener: Opener | null = null) =>
        (e: MouseEvent) => {
            if (!plain(e)) return;
            e.preventDefault();
            keep(opener);
            navigate(route, { state });
        };

    const openShow = (e: MouseEvent<HTMLAnchorElement>, id: number, opener: Opener, rate = false) => {
        if (!plain(e)) return;
        e.preventDefault();
        keep(opener);
        navigate({ name: 'show', id }, { state: rate ? RATE_SHOW : OPEN_SHOW });
    };

    // Tonight use is counted on the first Surprise me tap that opens the card, once a mount.
    const noted = useRef(false);
    const toggleSurprise = () => {
        if (open) {
            setOpen(false);
            setSurprise(null);
        } else {
            if (!noted.current) {
                noted.current = true;
                void noteFeature('tonight');
            }
            setOpen(true);
            setSurprise(nextSurprise(poolIds, []));
        }
    };

    const pool = useMemo(() => new Map(counts?.pool.map((r) => [r.show.id, r]) ?? []), [counts]);
    // An open card whose pick has left the pool (the data changed), or that had none while the pool
    // was empty, picks again once there's something to pick.
    useLayoutEffect(() => {
        if (open && counts && poolIds.length > 0 && (!surprise || !pool.has(surprise.id))) {
            setSurprise(nextSurprise(poolIds, surprise?.shown ?? []));
        }
    }, [open, counts, pool, poolIds, surprise]);

    // Before paint, once the data and the pick have settled: back where the person was, on what
    // they tapped. If that's gone (the card picked again), See the show, when the card is open.
    const main = useRef<HTMLElement>(null);
    useLayoutEffect(() => {
        const p = place.current;
        if (!counts || !p) return;
        if (p.surprise && poolIds.length > 0 && !(surprise && pool.has(surprise.id))) return;
        place.current = null;
        const opener = p.opener === null ? null : main.current?.querySelector<HTMLElement>(`[data-opener="${p.opener}"]`);
        (opener ?? main.current?.querySelector<HTMLElement>('[data-opener="see"]'))?.focus({ preventScroll: true });
        window.scrollTo(0, p.scrollY);
    }, [counts, pool, poolIds, surprise]);

    const pick = (() => {
        const r = surprise ? pool.get(surprise.id) : undefined;
        if (!r || !catalogue || !availability) return null;
        const t = cardText(r, catalogue, availability, settings);
        // The Shows list card's meta: service, star, score and warning.
        const meta = [t.service, t.starLabel, t.score === null ? '' : `${t.score}/100`, t.hasWarning ? t.warning : '']
            .filter(Boolean)
            .join(' · ');
        return { show: r.show, meta };
    })();

    return (
        <main
            className="lw-app-settings lw-app-has-nav lw-app-tonight"
            ref={main}
            // Leaving by the bottom bar keeps the screen as it is too, for the browser's Back.
            // Capture, so it's saved before the tab's own handler navigates.
            onClickCapture={(e) => {
                if ((e.target as Element).closest('.lw-app-nav')) keep(null);
            }}
        >
            <header className="lw-app-tonight__top">
                <h1 className="lw-app-home__title">This week</h1>
                {availability ? <p className="lw-app-home__sub">{headerLine(availability, settings)}</p> : null}
            </header>

            {!catalogue && offline ? (
                <Alert tone="warning" label="Offline">
                    You're offline, and the show list hasn't downloaded yet. Connect once to see your shows.
                </Alert>
            ) : null}

            {week ? (
                <OnAir
                    id="lw-app-tonight-mine"
                    heading="Your shows on air this week"
                    // No line until the device has answered, so the wrong one never flashes.
                    empty={
                        marks === null
                            ? null
                            : marks.watchList.size === 0
                              ? 'Add shows to your watch list to see them here first.'
                              : 'None of your shows air this week.'
                    }
                    prefix="mine"
                    mine
                    days={week.yours}
                    marks={marks}
                    onShow={openShow}
                />
            ) : null}

            <section className="lw-app-tonight__choices" aria-labelledby="lw-app-tonight-mood">
                <h2 id="lw-app-tonight-mood" className="lw-app-tonight__heading">
                    What are you in the mood for?
                </h2>
                <Choice
                    href={routePath({ name: 'tonight-new' })}
                    onClick={go({ name: 'tonight-new' }, SHOW_FROM_TONIGHT, 'new')}
                    icon={<SparkleIcon />}
                    tone="new"
                    title="Something new, like what I love"
                    line={
                        counts
                            ? counts.liked === 0
                                ? 'Like a few shows to get picks'
                                : `Based on ${plural(counts.liked, 'show', 'shows')} you liked`
                            : null
                    }
                />
                <Choice
                    href={routePath({ name: 'tonight-rewatch' })}
                    onClick={go({ name: 'tonight-rewatch' }, SHOW_FROM_TONIGHT, 'rewatch')}
                    icon={<MugIcon />}
                    tone="rewatch"
                    title="A comfort rewatch"
                    line={
                        counts
                            ? counts.rewatch === 0
                                ? 'Shows you watch and like will show up here'
                                : `${plural(counts.rewatch, 'finished or long-running favourite', 'finished or long-running favourites')}`
                            : null
                    }
                />
                <Choice
                    onClick={toggleSurprise}
                    icon={<DieIcon />}
                    tone="surprise"
                    title="Surprise me"
                    line={counts ? `One pick from ${plural(counts.pool.length, 'show', 'shows')} on your services` : 'Loading…'}
                    disabled={!counts}
                    aria-expanded={open && counts !== null}
                    aria-controls={open && counts ? SURPRISE_ID : undefined}
                />
                {open && counts ? (
                    <SurpriseCard
                        id={SURPRISE_ID}
                        pick={pick}
                        only={poolIds.length === 1}
                        onShow={openShow}
                        onTryAnother={() => setSurprise(nextSurprise(poolIds, surprise?.shown ?? []))}
                        onFilters={go({ name: 'shows' }, OPEN_FILTERS_STATE)}
                    />
                ) : null}

                <a className="lw-app-tonight__browse" href={routePath({ name: 'shows' })} onClick={go({ name: 'shows' }, null)}>
                    Browse all shows
                    <ChevronIcon />
                </a>
            </section>

            {week ? (
                <OnAir
                    id="lw-app-tonight-onair"
                    heading="Other shows on your services"
                    empty="Nothing else on your services this week."
                    prefix="air"
                    days={week.others}
                    marks={marks}
                    onShow={openShow}
                />
            ) : null}

            <BottomNav current="tonight" />
        </main>
    );
}
