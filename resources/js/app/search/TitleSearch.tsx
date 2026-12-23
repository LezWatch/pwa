import { useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { noteFeature, type Settings } from '../../store';
import { Button } from '../design';
import { WatchedIcon } from '../results/icons';
import { showMark, type Marks } from '../results/marks';
import { navigate, routePath } from '../router';
import type { Availability, Catalogue, Show } from '../types';
import { hiddenReason, REASON_TEXT, streamingNote } from './hidden';
import { normalize, prepareSearch, searchShows, TERM_LABEL } from './match';

/** Rows shown at first, and added by each "Show more": the same as the Shows list. */
const PAGE = 40;

export interface TitleSearchProps {
    catalogue: Catalogue;
    /** null when it couldn't load: results still show, without "Not on your services". */
    availability: Availability | null;
    settings: Settings;
    /** null while the device is still being read. */
    marks: Marks | null;
    query: string;
    onQuery(q: string): void;
    /** A plain click on a row, with how many rows were showing. A modified click is left to the browser. */
    onPick(show: Show, shown: number): void;
    /** A control at the end of each row, beside its link: onboarding's Liked toggle. */
    rowAction?(show: Show): ReactNode;
    label?: string;
    /** Focus the input on mount. */
    autoFocus?: boolean;
    /** Rows to show at first, to come back to a place after "Show more". Never fewer than a page. */
    initialShown?: number;
    /** Shown as rows while the query is empty, in the order given, under `emptyHeading`. */
    emptyShows?: Show[];
    emptyHeading?: string;
    /** false: no hidden-reason lines and no streaming note, for callers where "is it in my list" doesn't matter. */
    reasons?: boolean;
    /** false: a row's text isn't a link to the show, and `rowAction` is its only control. */
    rowLink?: boolean;
    /** With `rowLink` false: a click on the row outside its action. Touch and mouse only: the action is the accessible control. */
    onRowClick?(show: Show): void;
}

/** "2014–2016", "2019–" while on air, "2014" for one year, or "" with no start year. */
export function yearsText(show: Show): string {
    const { year_start: start, year_end: end, on_air } = show;
    if (start === null) return '';
    if (end !== null && end !== start) return `${start}–${end}`;
    if (end === null && on_air) return `${start}–`;
    return String(start);
}

const countText = (n: number) => (n === 1 ? '1 show' : `${n} shows`);

/**
 * Search over the catalogue on this device, by title and by trope, genre and network names.
 * It owns no route or history: callers pass the data and decide what a tap does.
 */
export function TitleSearch({
    catalogue,
    availability,
    settings,
    marks,
    query,
    onQuery,
    onPick,
    rowAction,
    label = 'Search shows',
    autoFocus = false,
    initialShown = PAGE,
    emptyShows,
    emptyHeading,
    reasons = true,
    rowLink = true,
    onRowClick,
}: TitleSearchProps) {
    const inputId = useId();
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLUListElement>(null);
    const noted = useRef(false);
    const firstAdded = useRef<number | null>(null);
    const [shown, setShown] = useState(() => Math.max(PAGE, initialShown));
    // Any change to the query starts again at one page, even back to an earlier query.
    const [shownFor, setShownFor] = useState(query);
    if (shownFor !== query) {
        setShownFor(query);
        setShown(PAGE);
    }

    const prepared = useMemo(() => prepareSearch(catalogue), [catalogue]);
    const hits = useMemo(() => searchShows(prepared, query), [prepared, query]);
    const empty = normalize(query).length === 0;
    const note = reasons ? streamingNote(availability, settings) : null;
    const rows: Array<{ show: Show; term?: (typeof hits)[number]['term'] }> = empty ? (emptyShows ?? []).map((show) => ({ show })) : hits;

    useEffect(() => {
        if (autoFocus) input.current?.focus();
        // On mount only.
    }, []);

    // Counted once a mount, as soon as there is something to search for. Never what was typed.
    useEffect(() => {
        if (empty || noted.current) return;
        noted.current = true;
        void noteFeature('search');
    }, [empty]);

    useEffect(() => {
        if (firstAdded.current === null) return;
        const ul = list.current;
        const from = firstAdded.current;
        firstAdded.current = null;
        if (!ul) return;
        // The first added row's link, or its action when rows aren't links. A row with neither
        // (a rated show in onboarding) is passed over, and with none at all the list itself
        // takes focus, so keyboard users never drop to the top of the page.
        const target = [...ul.children]
            .slice(from)
            .map((row) => row.querySelector<HTMLElement>('a, .lw-app-search__action button'))
            .find((el) => el !== null);
        (target ?? ul).focus();
    }, [shown]);

    const pick = (show: Show) => (e: MouseEvent<HTMLAnchorElement>) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onPick(show, shown);
    };

    const status = empty ? 'Search titles, tropes, genres and networks.' : hits.length === 0 ? `No shows match “${query.trim()}”.` : countText(hits.length);

    return (
        <div className="lw-app-search">
            <div className="lw-field">
                <label className="lw-field__label" htmlFor={inputId}>
                    {label}
                </label>
                <input
                    ref={input}
                    id={inputId}
                    className="lw-input lw-app-search__input"
                    type="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={query}
                    onChange={(e) => onQuery(e.target.value)}
                    onKeyDown={(e) => {
                        // Results are already showing: Enter only puts the keyboard away.
                        if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                />
            </div>

            {note === 'no-region' ? (
                <p className="lw-app-search__note">
                    <a
                        className="lw-app-search__country"
                        href={routePath({ name: 'setup', step: 1 })}
                        onClick={(e) => {
                            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                            e.preventDefault();
                            navigate({ name: 'setup', step: 1 });
                        }}
                    >
                        Choose your country
                    </a>{' '}
                    to see which shows you can stream.
                </p>
            ) : note === 'no-availability' ? (
                <p className="lw-app-search__note">
                    Streaming details aren't available right now, so this can't say what's on your services.
                </p>
            ) : null}

            <p className="lw-app-search__status" aria-live="polite">
                {status}
            </p>

            {empty && emptyHeading && rows.length > 0 ? <h2 className="lw-app-search__heading">{emptyHeading}</h2> : null}

            {rows.length > 0 ? (
                <>
                    <ul className="lw-app-search__list" ref={list} tabIndex={-1}>
                        {rows.slice(0, shown).map(({ show, term }) => {
                            // No reason until the device's marks are read, rather than a wrong one.
                            const reason = marks && reasons ? hiddenReason(show, catalogue, availability, settings, marks) : null;
                            const years = yearsText(show);
                            const mark = showMark(marks, show.id);
                            const body = (
                                <>
                                    <span className="lw-app-search__title">
                                        {show.title}
                                        {mark ? <WatchedIcon className="lw-app-titlewatched" label={mark} /> : null}
                                    </span>
                                    {years ? <span className="lw-app-search__line">{years}</span> : null}
                                    {reason ? (
                                        <span className="lw-app-search__line lw-app-search__reason">{REASON_TEXT[reason]}</span>
                                    ) : term ? (
                                        <span className="lw-app-search__line lw-app-search__term">
                                            {TERM_LABEL[term.kind]}: {term.name}
                                        </span>
                                    ) : null}
                                </>
                            );
                            return (
                                <li
                                    key={show.id}
                                    className="lw-app-search__row"
                                    onClick={
                                        rowLink
                                            ? undefined
                                            : (e) => {
                                                  if ((e.target as Element).closest('.lw-app-search__action')) return;
                                                  onRowClick?.(show);
                                              }
                                    }
                                >
                                    {rowLink ? (
                                        <a
                                            className="lw-app-search__link"
                                            href={routePath({ name: 'show', id: show.id })}
                                            data-show-id={show.id}
                                            onClick={pick(show)}
                                        >
                                            {body}
                                        </a>
                                    ) : (
                                        <div className="lw-app-search__link lw-app-search__text" data-show-id={show.id}>
                                            {body}
                                        </div>
                                    )}
                                    {rowAction ? <div className="lw-app-search__action">{rowAction(show)}</div> : null}
                                </li>
                            );
                        })}
                    </ul>
                    {shown < rows.length ? (
                        <div className="lw-app-home__more">
                            <Button
                                onClick={() => {
                                    firstAdded.current = shown;
                                    setShown(shown + PAGE);
                                }}
                            >
                                Show more
                            </Button>
                        </div>
                    ) : null}
                </>
            ) : null}
        </div>
    );
}
