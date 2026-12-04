import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import { isWatched, setWatched, type Settings } from '../../store';
import { loadAvailability, loadCatalogue, OfflineError } from '../data';
import { Alert, Badge, ScoreMeter } from '../design';
import { useReport } from '../errors';
import { BottomNav } from '../results/BottomNav';
import { showServices } from '../results/filter';
import { BackIcon, CheckIcon, SkullIcon, StarFillIcon } from '../results/icons';
import { cardText, type CardText } from '../results/labels';
import { ViewerScore } from '../results/ViewerScore';
import { backToList } from '../router';

type State =
    | { kind: 'loading' }
    | { kind: 'offline' }
    | { kind: 'missing' }
    | { kind: 'found'; title: string; score: number | null; text: CardText };

/** C1: one show, its LWTV score, the viewer score, and Mark as watched. */
export function ShowDetail({ id, settings }: { id: number; settings: Settings }) {
    const report = useReport();
    const [state, setState] = useState<State>({ kind: 'loading' });
    // null until the device has answered, so the button never shows the wrong state first.
    const [watched, setWatchedState] = useState<boolean | null>(null);
    const saving = useRef(false);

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
                });
            },
            (e) => {
                if (!live) return;
                if (e instanceof OfflineError) setState({ kind: 'offline' });
                else report(e);
            },
        );
        isWatched(id).then(
            (w) => live && setWatchedState(w),
            (e) => live && report(e),
        );
        return () => {
            live = false;
        };
    }, [id, settings, report]);

    const toggle = () => {
        if (watched === null || saving.current) return;
        const next = !watched;
        saving.current = true;
        setWatched(id, next)
            .then(() => setWatchedState(next), report)
            .finally(() => {
                saving.current = false;
            });
    };

    const back = (e: MouseEvent) => {
        e.preventDefault();
        backToList();
    };
    const backLink = (className: string, children: ReactNode) => (
        <a href="/" className={className} onClick={back} aria-label="Back to your shows">
            {children}
        </a>
    );

    return (
        <main className="lw-app-show lw-app-has-nav">
            <header className="lw-app-show__top">
                {/* The offline and not-found states have their own, larger way back. */}
                {state.kind === 'found' || state.kind === 'loading' ? backLink('lw-app-show__back', <BackIcon />) : null}
                <img className="lw-app-home__logo" src={logo} alt="LezWatch.TV" />
            </header>

            {state.kind === 'offline' ? (
                <>
                    <Alert tone="warning" label="Offline">
                        You're offline, and the show list hasn't downloaded yet. Connect once to see this show.
                    </Alert>
                    {backLink('lw-btn lw-btn--outline lw-app-show__wide', 'Back to your shows')}
                </>
            ) : state.kind === 'missing' ? (
                <section className="lw-app-show__missing">
                    <h1 className="lw-app-show__title">We can't find that show</h1>
                    <p>It isn't in the show list on this device. The link may be wrong, or the show was removed.</p>
                    {backLink('lw-btn lw-btn--outline lw-app-show__wide', 'Back to your shows')}
                </section>
            ) : state.kind === 'found' ? (
                <>
                    <div className="lw-app-show__heading">
                        <h1 className="lw-app-show__title">{state.title}</h1>
                        {/* The icons sit beside the name, outside the heading, so its name stays the title. */}
                        {state.text.star || state.text.death ? (
                            <span className="lw-app-show__marks">
                                {state.text.star ? (
                                    <StarFillIcon
                                        className={`lw-app-titlestar lw-app-titlestar--${state.text.star}`}
                                        label={state.text.starLabel}
                                    />
                                ) : null}
                                {state.text.death ? (
                                    <SkullIcon className="lw-app-titledeath" label="A queer character dies" />
                                ) : null}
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
                        {watched ? (
                            <>
                                {/* Inert until the rate sheet (#10): aria-disabled keeps it focusable, so the note is heard. */}
                                <button
                                    type="button"
                                    className="lw-app-rate"
                                    aria-disabled="true"
                                    aria-describedby="rate-later-note"
                                >
                                    Rate this show
                                </button>
                                <p id="rate-later-note" className="lw-app-show__hint">
                                    Rating comes in a later update.
                                </p>
                            </>
                        ) : null}
                    </div>
                </>
            ) : null}

            <BottomNav current="show" />
        </main>
    );
}
