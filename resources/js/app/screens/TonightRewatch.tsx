import { useEffect, useMemo, useRef, type MouseEvent } from 'react';
import { noteFeature, type Settings } from '../../store';
import { showMark } from '../results/marks';
import { cardText } from '../results/labels';
import { ShowCard } from '../results/ShowCard';
import { navigate, routePath, showFromTonight } from '../router';
import { rewatchShows } from '../tonight/picks';
import { plain, TonightList, useListPlace } from '../tonight/TonightList';
import { useTonightData } from '../tonight/useTonightData';
import type { Show } from '../types';

/** Shows open with this list's name and path, for their back link. */
const OPEN_STATE = showFromTonight({ name: 'tonight-rewatch' });

/** "Ended 2021 · 4 seasons", or "Still on · 22 seasons". */
function status(show: Show): string {
    const end = show.on_air ? 'Still on' : show.year_end === null ? 'Ended' : `Ended ${show.year_end}`;
    const seasons = show.seasons === null ? null : `${show.seasons} ${show.seasons === 1 ? 'season' : 'seasons'}`;
    return [end, seasons].filter(Boolean).join(' · ');
}

export function TonightRewatch({ settings }: { settings: Settings }) {
    const { catalogue, availability, marks, offline } = useTonightData();
    const list = useMemo(
        () =>
            catalogue && availability && marks
                ? {
                      catalogue,
                      availability,
                      marks,
                      shows: rewatchShows(catalogue, availability, settings, marks, new Date().getFullYear()),
                  }
                : null,
        [catalogue, availability, marks, settings],
    );

    // Counted once a mount: this choice was opened, never what it listed.
    useEffect(() => {
        void noteFeature('tonight');
    }, []);

    const main = useRef<HTMLElement>(null);
    const { keep } = useListPlace(main, list !== null);

    const browse = (e: MouseEvent) => {
        if (!plain(e)) return;
        e.preventDefault();
        navigate({ name: 'shows' });
    };

    return (
        <TonightList title="A comfort rewatch" offline={!catalogue && offline} main={main}>
            {list && list.shows.length === 0 ? (
                <section className="lw-app-home__choose">
                    <p>Shows you've watched and liked show up here once they've ended or have 10 seasons or more.</p>
                    <a href={routePath({ name: 'shows' })} className="lw-btn lw-btn--outline" onClick={browse}>
                        Browse all shows
                    </a>
                </section>
            ) : list ? (
                <div className="lw-app-cards">
                    {list.shows.map((r) => {
                        const text = cardText(r, list.catalogue, list.availability, settings);
                        return (
                            <ShowCard
                                key={r.show.id}
                                id={r.show.id}
                                title={r.show.title}
                                // The status line takes the meta line's place.
                                text={{
                                    ...text,
                                    meta: '',
                                    onAir: false,
                                    service: r.services.length > 0 ? text.service : 'Not on your services',
                                }}
                                note={status(r.show)}
                                mark={showMark(list.marks, r.show.id)}
                                openState={OPEN_STATE}
                                onOpen={() => keep(r.show.id, list.shows.length)}
                            />
                        );
                    })}
                </div>
            ) : null}
        </TonightList>
    );
}
