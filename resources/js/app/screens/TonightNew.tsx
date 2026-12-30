import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { noteFeature, type Settings } from '../../store';
import { Button } from '../design';
import { OPEN_FILTERS_STATE } from '../results/BottomNav';
import type { Result } from '../results/filter';
import { cardText, countLabel } from '../results/labels';
import { ShowCard } from '../results/ShowCard';
import { LOVED_FROM_TONIGHT_NEW, navigate, routePath, showFromTonight, type Route } from '../router';
import { coldStartPicks, newPicks } from '../tonight/picks';
import { plain, TonightList, useListPlace } from '../tonight/TonightList';
import { useTonightData } from '../tonight/useTonightData';

/** Shows open with this list's name and path, for their back link. */
const OPEN_STATE = showFromTonight({ name: 'tonight-new' });

/** Cards shown at first, and added by each "Show more". */
const PAGE = 20;

export function TonightNew({ settings }: { settings: Settings }) {
    const { catalogue, availability, marks, offline } = useTonightData();
    /** null until the data is in. With nothing liked (`cold`), the picks are Shows We Love. */
    const list = useMemo(() => {
        if (!catalogue || !availability || !marks) return null;
        const cold = marks.liked.size === 0;
        const titles = new Map(catalogue.shows.map((s) => [s.id, s.title]));
        const picks: { result: Result; note: string | null }[] = cold
            ? coldStartPicks(catalogue, availability, settings, marks).map((result) => ({ result, note: null }))
            : newPicks(catalogue, availability, settings, marks).map(({ hit, result }) => ({
                  result,
                  note: [`Because you liked ${titles.get(hit.because)}`, hit.shared.join(', ')].filter(Boolean).join(' · '),
              }));
        return { catalogue, availability, cold, liked: marks.liked.size, picks };
    }, [catalogue, availability, marks, settings]);

    // Counted once a mount: this choice was opened, never what it listed.
    useEffect(() => {
        void noteFeature('tonight');
    }, []);

    const main = useRef<HTMLElement>(null);
    const { initialShown, keep } = useListPlace(main, list !== null);
    const [shown, setShown] = useState(Math.max(PAGE, initialShown ?? PAGE));
    const cards = useRef<HTMLDivElement>(null);
    /** Index of the first card a "Show more" added, to focus once it renders. */
    const firstAdded = useRef<number | null>(null);

    // "Show more" may unmount itself on the last page; focus the first card it added.
    useEffect(() => {
        if (firstAdded.current === null) return;
        const card = cards.current?.children[firstAdded.current] as HTMLElement | undefined;
        firstAdded.current = null;
        card?.focus();
    }, [shown]);

    const go = (route: Route, state: unknown) => (e: MouseEvent) => {
        if (!plain(e)) return;
        e.preventDefault();
        navigate(route, { state });
    };

    return (
        <TonightList
            title="Something new, like what I love"
            line={
                list && !list.cold && list.picks.length > 0
                    ? `${countLabel(list.picks.length)} on your services, closest first. Based on ${countLabel(list.liked)} you liked.`
                    : null
            }
            offline={!catalogue && offline}
            main={main}
        >
            {list?.cold ? (
                <section className="lw-app-home__choose">
                    <p>Mark a few shows you've watched as Liked, and we'll find more like them.</p>
                    <a
                        href={routePath({ name: 'setup', step: 4 })}
                        className="lw-btn lw-btn--solid"
                        onClick={go({ name: 'setup', step: 4 }, LOVED_FROM_TONIGHT_NEW)}
                    >
                        Shows you've loved
                    </a>
                </section>
            ) : list && list.picks.length === 0 ? (
                <section className="lw-app-home__choose">
                    <p>Nothing new matches what you liked with your filters.</p>
                    <a
                        href={routePath({ name: 'shows' })}
                        className="lw-btn lw-btn--outline"
                        onClick={go({ name: 'shows' }, OPEN_FILTERS_STATE)}
                    >
                        Filters
                    </a>
                </section>
            ) : null}

            {list && list.picks.length > 0 ? (
                <>
                    {list.cold ? <h2 className="lw-app-tonight__heading">Shows We Love</h2> : null}
                    <div className="lw-app-cards" ref={cards}>
                        {list.picks.slice(0, shown).map(({ result, note }) => (
                            <ShowCard
                                key={result.show.id}
                                id={result.show.id}
                                title={result.show.title}
                                text={cardText(result, list.catalogue, list.availability, settings)}
                                note={note}
                                openState={OPEN_STATE}
                                onOpen={() => keep(result.show.id, shown)}
                            />
                        ))}
                    </div>
                    {shown < list.picks.length ? (
                        <div className="lw-app-home__more">
                            <Button
                                onClick={() => {
                                    firstAdded.current = shown;
                                    setShown((n) => n + PAGE);
                                }}
                            >
                                Show more
                            </Button>
                        </div>
                    ) : null}
                </>
            ) : null}
        </TonightList>
    );
}
