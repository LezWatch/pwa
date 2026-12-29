import { useId, useMemo, type MouseEvent, type Ref } from 'react';
import type { Settings } from '../../store';
import { passesFilters, showServices } from '../results/filter';
import { WatchedIcon } from '../results/icons';
import { showMark, type Marks } from '../results/marks';
import { routePath } from '../router';
import { REASON_TEXT, streamingNote } from '../search/hidden';
import { yearsText } from '../search/TitleSearch';
import type { Availability, Catalogue, Show } from '../types';
import { prepareSimilar, rankSimilar, type SimilarHit } from './rank';

/** Rows in the section. A nudge, not a second list: no "Show more". */
export const MORE_LIKE_THIS = 6;

export const PICKED_TEXT = 'Picked by LWTV';

export interface MoreLikeThisProps {
    showId: number;
    catalogue: Catalogue;
    /** null when it couldn't load: rows still show, without "Not on your services". */
    availability: Availability | null;
    settings: Settings;
    /** Already read: the caller draws nothing until it is, so no row shows that the filters would hide. */
    marks: Marks;
    /** A plain click on a row. A modified click is left to the browser. */
    onOpen(show: Show): void;
    /** Focused when the page comes back and the row it opened is gone. */
    headingRef?: Ref<HTMLHeadingElement>;
}

const why = (hit: SimilarHit) => (hit.picked ? PICKED_TEXT : hit.shared.join(', '));

/**
 * The show page's "More like this": up to 6 shows ranked against this one. The person's filters
 * and Not for me are respected; a show on none of their services still shows, and says so.
 * "Only shows I've rated" is a way of viewing the list, not a filter, so it's set aside.
 */
export function MoreLikeThis({ showId, catalogue, availability, settings, marks, onOpen, headingRef }: MoreLikeThisProps) {
    const id = useId();
    const hits = useMemo(
        () =>
            rankSimilar(prepareSimilar(catalogue), [showId], {
                eligible: (s) => passesFilters(s, settings, catalogue, marks),
            }).slice(0, MORE_LIKE_THIS),
        [catalogue, showId, settings, marks],
    );
    if (hits.length === 0) return null;
    // No line on every row when streaming can't be known, as in search.
    const streamingKnown = availability !== null && streamingNote(availability, settings) === null;

    const open = (show: Show) => (e: MouseEvent<HTMLAnchorElement>) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onOpen(show);
    };

    return (
        <section className="lw-app-similar" aria-labelledby={id}>
            <h2 id={id} className="lw-app-similar__heading" tabIndex={-1} ref={headingRef}>
                More like this
            </h2>
            <ul className="lw-app-search__list">
                {hits.map((hit) => {
                    const { show } = hit;
                    const mark = showMark(marks, show.id);
                    const years = yearsText(show);
                    const reason = why(hit);
                    const line = [years, reason].filter(Boolean).join(' · ');
                    const offServices = streamingKnown && showServices(show, availability, settings).length === 0;
                    return (
                        <li key={show.id} className="lw-app-search__row">
                            <a
                                className="lw-app-search__link"
                                href={routePath({ name: 'show', id: show.id })}
                                data-show-id={show.id}
                                onClick={open(show)}
                            >
                                <span className="lw-app-search__title">
                                    {show.title}
                                    {mark ? <WatchedIcon className="lw-app-titlewatched" label={mark} /> : null}
                                </span>
                                {line ? <span className="lw-app-search__line">{line}</span> : null}
                                {offServices ? (
                                    <span className="lw-app-search__line lw-app-search__reason">{REASON_TEXT.services}</span>
                                ) : null}
                            </a>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
