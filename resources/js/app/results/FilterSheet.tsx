import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { defaultSettings, type Settings } from '../../store';
import { Button } from '../design';
import { cleanTerms, hasAntiShows } from '../setup/logic';
import type { Availability, Catalogue } from '../types';
import { ChoiceCard } from '../ui/ChoiceCard';
import { Switch } from '../ui/Switch';
import { TermList, type TermChoices } from '../ui/TermList';
import { useSheet } from '../ui/useSheet';
import { filterShows, hasAddedDates, listOrder } from './filter';
import { BackIcon, ChevronIcon } from './icons';
import {
    applyLabel,
    HIDE_SWITCHES,
    RATED_ONLY_HELP,
    RATED_ONLY_LABEL,
    RATED_ONLY_SORT_HELP,
    SORT_ADDED_HELP,
    SORT_YEAR_HELP,
    sortChoices,
    termSummary,
    TRIGGER_HELP,
    TRIGGER_SEGMENTS,
} from './labels';
import type { Marks } from './marks';

/** The sheet's main page, or one of its two term sub-pages. */
export type SheetPage = 'main' | TermPage;
export type TermPage = 'genres' | 'tropes';

export interface FilterSheetProps {
    catalogue: Catalogue;
    availability: Availability;
    settings: Settings;
    /** This device's watched and rated lists, for the count. Never sent anywhere. */
    marks: Marks;
    /** Which page is showing. Home owns it, since each sub-page has its own history entry. */
    page: SheetPage;
    /** Home saves the draft, then closes. If it rejects, the person can try again. */
    onApply(draft: Settings): Promise<void>;
    /** Discard the draft. */
    onClose(): void;
    /** Genres or Tropes tapped on the main page. */
    onPage(page: TermPage): void;
    /** "Filters" or Escape on a sub-page: back to the main page, keeping the draft. */
    onBack(): void;
}

type Tier = Settings['starTiers'][number];

const TIERS: Array<{ id: Tier; label: string }> = [
    { id: 'gold', label: 'Gold' },
    { id: 'silver', label: 'Silver' },
    { id: 'bronze', label: 'Bronze' },
];

const PAGE_TITLES: Record<TermPage, string> = { genres: 'Genres', tropes: 'Tropes' };
const TERM_PAGES: TermPage[] = ['genres', 'tropes'];
const titleId = (page: SheetPage) => (page === 'main' ? 'filters-title' : `filters-${page}-title`);

export function FilterSheet({
    catalogue,
    availability,
    settings,
    marks,
    page,
    onApply,
    onClose,
    onPage,
    onBack,
}: FilterSheetProps) {
    // One draft for as long as the sheet is open, whichever page is showing. Its order is the one
    // the list shows, so a saved "Recently added" with no dates yet opens on the default.
    const [draft, setDraft] = useState<Settings>(() => ({ ...settings, sort: listOrder(settings.sort, catalogue) }));
    const [busy, setBusy] = useState(false);
    const panel = useRef<HTMLDivElement>(null);
    /** The current page's title. */
    const heading = useRef<HTMLHeadingElement>(null);
    const pageButtons = { genres: useRef<HTMLButtonElement>(null), tropes: useRef<HTMLButtonElement>(null) };
    const mainBody = useRef<HTMLDivElement>(null);
    /** The main page's scroll, kept while a sub-page is showing. */
    const mainScroll = useRef(0);
    const shown = useRef<SheetPage>(page);
    /** Which way the page that just appeared came in, for the slide. None on first open. */
    const [slide, setSlide] = useState<{ page: SheetPage; enter?: 'forward' | 'back' }>({ page });
    // Worked out during render, so the new page mounts with its slide already on.
    const enter = slide.page === page ? slide.enter : page === 'main' ? 'back' : 'forward';
    if (slide.page !== page) setSlide({ page, enter });

    // Escape, the Tab wrap, and dragging the handle down, which closes the sheet like Back and
    // throws the draft away. Escape on a sub-page only goes back a page.
    const { grip } = useSheet(panel, heading, onClose, page === 'main' ? onClose : onBack);

    const hasAnti = useMemo(() => hasAntiShows(catalogue), [catalogue]);
    const sorts = useMemo(() => sortChoices(hasAddedDates(catalogue)), [catalogue]);
    const count = useMemo(() => filterShows(catalogue, availability, draft, marks).length, [catalogue, availability, draft, marks]);
    const noTier = draft.starsOnly && draft.starTiers.length === 0;

    // Before paint: the main page comes back where it was, not at the top first.
    useLayoutEffect(() => {
        if (page === 'main' && mainBody.current) mainBody.current.scrollTop = mainScroll.current;
    }, [page]);

    // A sub-page focuses its title. Back on the main page, focus returns to the button that
    // opened the sub-page, without scrolling the page away from where it was.
    useEffect(() => {
        const from = shown.current;
        shown.current = page;
        if (page === 'main' && from !== 'main') pageButtons[from].current?.focus({ preventScroll: true });
        else heading.current?.focus();
        // pageButtons holds refs, which never change.
    }, [page]);

    const patch = (p: Partial<Settings>) => setDraft((d) => ({ ...d, ...p }));
    const setTerms = (p: TermPage, next: TermChoices) => patch(p === 'genres' ? { genres: next } : { tropes: next });

    const toggleTier = (tier: Tier) => {
        if (!draft.starsOnly) return;
        const on = draft.starTiers.includes(tier);
        patch({ starTiers: TIERS.map((t) => t.id).filter((t) => (t === tier ? !on : draft.starTiers.includes(t))) });
    };

    const reset = () =>
        setDraft((d) => ({ ...defaultSettings(), region: d.region, services: d.services, setupComplete: d.setupComplete }));

    const apply = async () => {
        if (busy || noTier) return;
        setBusy(true);
        try {
            // Saved the same way setup saves them.
            await onApply({
                ...draft,
                tropes: cleanTerms(draft.tropes, catalogue.terms.tropes),
                genres: cleanTerms(draft.genres, catalogue.terms.genres),
                showAnti: hasAnti && draft.showAnti,
            });
        } catch {
            // Home reports the error; let the person try again.
            setBusy(false);
        }
    };

    const close = (
        <button type="button" className="lw-app-filters__close" aria-label="Close filters" onClick={onClose}>
            <span aria-hidden="true">✕</span>
        </button>
    );

    const mainPage = (
        <>
            <div className="lw-app-filters__top">
                <h2 id={titleId('main')} className="lw-app-filters__title" tabIndex={-1} ref={heading}>
                    Filters
                </h2>
                <button type="button" className="lw-app-linkbtn" onClick={reset}>
                    Reset
                </button>
                {close}
            </div>

            <div
                className="lw-app-filters__body"
                ref={mainBody}
                onScroll={(e) => (mainScroll.current = e.currentTarget.scrollTop)}
            >
                <div className="lw-app-filters__pages">
                    {TERM_PAGES.map((p) => {
                        const summary = termSummary(draft[p], catalogue.terms[p]);
                        return (
                            <button
                                key={p}
                                type="button"
                                className="lw-app-pagebtn"
                                aria-label={`${PAGE_TITLES[p]}, ${summary.spoken}`}
                                ref={pageButtons[p]}
                                onClick={() => onPage(p)}
                            >
                                <span className="lw-app-pagebtn__text">
                                    <span className="lw-app-pagebtn__name">{PAGE_TITLES[p]}</span>
                                    <span className="lw-app-pagebtn__summary">{summary.text}</span>
                                </span>
                                <ChevronIcon />
                            </button>
                        );
                    })}
                </div>

                <div className="lw-app-filters__group" role="group" aria-labelledby="filters-ratings">
                    <h3 className="lw-app-filters__legend" id="filters-ratings">
                        Your ratings
                    </h3>
                    <Switch
                        label={RATED_ONLY_LABEL}
                        description={RATED_ONLY_HELP}
                        checked={draft.ratedOnly}
                        onChange={(v) => patch({ ratedOnly: v })}
                    />
                </div>

                <fieldset className="lw-app-filters__group lw-app-filters__choices">
                    <legend className="lw-app-filters__legend">List order</legend>
                    {sorts.map((o) => (
                        <ChoiceCard
                            key={o.value}
                            type="radio"
                            name="sheet-sort"
                            label={o.label}
                            checked={draft.sort === o.value}
                            disabled={draft.ratedOnly}
                            onChange={() => patch({ sort: o.value })}
                        />
                    ))}
                    {draft.ratedOnly ? (
                        <p className="lw-app-filters__help">{RATED_ONLY_SORT_HELP}</p>
                    ) : draft.sort === 'newest' || draft.sort === 'oldest' ? (
                        <p className="lw-app-filters__help">{SORT_YEAR_HELP}</p>
                    ) : draft.sort === 'recent' ? (
                        <p className="lw-app-filters__help">{SORT_ADDED_HELP}</p>
                    ) : null}
                </fieldset>

                <div className="lw-app-filters__group" role="group" aria-labelledby="filters-hide">
                    <h3 className="lw-app-filters__legend" id="filters-hide">
                        Hide
                    </h3>
                    {HIDE_SWITCHES.map((h) => (
                        <Switch
                            key={h.key}
                            label={h.label}
                            description={h.description}
                            checked={draft[h.key]}
                            onChange={(v) => patch({ [h.key]: v })}
                        />
                    ))}
                </div>

                <fieldset className="lw-app-filters__group">
                    <legend className="lw-app-filters__legend">Trigger warnings</legend>
                    <div className="lw-app-segments">
                        {TRIGGER_SEGMENTS.map((seg) => (
                            <label key={seg.value} className="lw-app-segment">
                                <input
                                    type="radio"
                                    name="sheet-triggers"
                                    value={seg.value}
                                    aria-label={seg.name}
                                    checked={draft.triggers === seg.value}
                                    onChange={() => patch({ triggers: seg.value })}
                                />
                                <span aria-hidden="true">{seg.short}</span>
                            </label>
                        ))}
                    </div>
                    <p className="lw-app-filters__help">{TRIGGER_HELP[draft.triggers]}</p>
                </fieldset>

                <div className="lw-app-filters__group" role="group" aria-labelledby="filters-stars">
                    <h3 className="lw-app-filters__legend" id="filters-stars">
                        Stars
                    </h3>
                    <Switch label="Only show starred shows" checked={draft.starsOnly} onChange={(v) => patch({ starsOnly: v })} />
                    <div className="lw-app-tiers">
                        {TIERS.map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                className="lw-app-tier"
                                aria-pressed={draft.starTiers.includes(t.id)}
                                aria-disabled={draft.starsOnly ? undefined : 'true'}
                                onClick={() => toggleTier(t.id)}
                            >
                                {draft.starTiers.includes(t.id) ? <span aria-hidden="true">✓</span> : null}
                                <span className={`lw-app-star lw-app-star--${t.id}`} aria-hidden="true">
                                    ★
                                </span>
                                {t.label}
                            </button>
                        ))}
                    </div>
                    <Switch
                        label="Show Black-star shows"
                        description={hasAnti ? undefined : 'None right now'}
                        checked={draft.showAnti}
                        disabled={!hasAnti}
                        onChange={(v) => patch({ showAnti: v })}
                    />
                </div>
            </div>
        </>
    );

    const termPage = (p: TermPage) => (
        <>
            <div className="lw-app-filters__top">
                <button type="button" className="lw-app-filters__back" onClick={onBack}>
                    <BackIcon />
                    Filters
                </button>
                <h2 id={titleId(p)} className="lw-app-filters__title" tabIndex={-1} ref={heading}>
                    {PAGE_TITLES[p]}
                </h2>
                <button
                    type="button"
                    className="lw-app-linkbtn"
                    aria-label={`Clear ${p}`}
                    onClick={() => setTerms(p, {})}
                >
                    Clear
                </button>
                {close}
            </div>
            <div className="lw-app-filters__body">
                {/* Mounted per opening, so the picks-first order is set each time the page opens. */}
                <TermList
                    dictionary={catalogue.terms[p]}
                    choices={draft[p]}
                    noun={p}
                    onChange={(next) => setTerms(p, next)}
                />
            </div>
        </>
    );

    return (
        <div
            className="lw-app-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId(page)}
            onClick={(e) => {
                if (!panel.current?.contains(e.target as Node)) onClose();
            }}
        >
            <div className={`lw-app-sheet__panel lw-app-filters${page === 'main' ? '' : ' lw-app-filters--sub'}`} ref={panel}>
                <div className="lw-app-filters__grip" aria-hidden="true" {...grip}>
                    <div className="lw-app-filters__handle" />
                </div>

                <div className="lw-app-filters__page" key={page} data-enter={enter}>
                    {page === 'main' ? mainPage : termPage(page)}
                </div>

                <div className="lw-app-filters__apply">
                    {noTier ? <p className="lw-app-filters__help">Pick at least one star, or turn this off.</p> : null}
                    <Button onClick={apply} disabled={noTier || busy}>
                        {applyLabel(count)}
                    </Button>
                </div>
            </div>
        </div>
    );
}
