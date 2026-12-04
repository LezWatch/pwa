import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { defaultSettings, type Settings } from '../../store';
import { Button } from '../design';
import { cleanTropes, hasAntiShows } from '../setup/logic';
import type { Availability, Catalogue } from '../types';
import { Switch } from '../ui/Switch';
import { byName, filterShows } from './filter';
import { applyLabel, TRIGGER_HELP, TRIGGER_SEGMENTS } from './labels';

export interface FilterSheetProps {
    catalogue: Catalogue;
    availability: Availability;
    settings: Settings;
    /** Home saves the draft, then closes. If it rejects, the person can try again. */
    onApply(draft: Settings): Promise<void>;
    /** Discard the draft. */
    onClose(): void;
}

type Choice = 'include' | 'exclude' | undefined;
type Tier = Settings['starTiers'][number];

/** Any, then Include, then Exclude, then back to Any. */
export function nextTrope(v: Choice): Choice {
    if (v === undefined) return 'include';
    return v === 'include' ? 'exclude' : undefined;
}

const TIERS: Array<{ id: Tier; label: string }> = [
    { id: 'gold', label: 'Gold' },
    { id: 'silver', label: 'Silver' },
    { id: 'bronze', label: 'Bronze' },
];

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** How far down, in px, the handle has to be dragged before letting go closes the sheet. */
export const DRAG_CLOSE = 80;

export function FilterSheet({ catalogue, availability, settings, onApply, onClose }: FilterSheetProps) {
    const [draft, setDraft] = useState<Settings>(settings);
    const [busy, setBusy] = useState(false);
    const panel = useRef<HTMLDivElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    /** Where the handle drag started, or null when there is none. */
    const dragFrom = useRef<number | null>(null);

    // Included first, then excluded, then the rest, each by name. Fixed on mount so chips don't jump.
    const [tropeIds] = useState(() => {
        const rank = (id: string) => (settings.tropes[Number(id)] === 'include' ? 0 : settings.tropes[Number(id)] === 'exclude' ? 1 : 2);
        const name = (id: string) => catalogue.terms.tropes[id].name;
        return Object.keys(catalogue.terms.tropes).sort((a, b) => rank(a) - rank(b) || byName.compare(name(a), name(b)));
    });

    const hasAnti = useMemo(() => hasAntiShows(catalogue), [catalogue]);
    const count = useMemo(() => filterShows(catalogue, availability, draft).length, [catalogue, availability, draft]);
    const noTier = draft.starsOnly && draft.starTiers.length === 0;

    useEffect(() => {
        heading.current?.focus();
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
                return;
            }
            if (e.key !== 'Tab' || !panel.current) return;
            const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE));
            if (items.length === 0) return;
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (e.shiftKey && (active === first || active === heading.current || !panel.current.contains(active))) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && (active === last || !panel.current.contains(active))) {
                e.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    const patch = (p: Partial<Settings>) => setDraft((d) => ({ ...d, ...p }));

    // Dragging the handle down closes the sheet like Back, throwing the draft away. The gesture
    // starts only on the handle, so it never fights the body's scrolling. Keyboard and screen
    // reader users have Escape and the close button instead.
    const dragged = (y: number) => Math.max(0, y - (dragFrom.current ?? y));
    const endDrag = (close: boolean) => {
        dragFrom.current = null;
        if (panel.current) {
            panel.current.style.transition = '';
            panel.current.style.transform = '';
        }
        if (close) onClose();
    };
    const grip = {
        onPointerDown(e: PointerEvent<HTMLDivElement>) {
            if (!e.isPrimary) return;
            dragFrom.current = e.clientY;
            // Follow the finger with no lag; the snap back on release animates.
            if (panel.current) panel.current.style.transition = 'none';
            // Not in jsdom.
            e.currentTarget.setPointerCapture?.(e.pointerId);
        },
        onPointerMove(e: PointerEvent<HTMLDivElement>) {
            if (dragFrom.current === null || !panel.current) return;
            panel.current.style.transform = `translateY(${dragged(e.clientY)}px)`;
        },
        onPointerUp(e: PointerEvent<HTMLDivElement>) {
            if (dragFrom.current === null) return;
            endDrag(dragged(e.clientY) >= DRAG_CLOSE);
        },
        onPointerCancel() {
            if (dragFrom.current !== null) endDrag(false);
        },
    };

    const toggleTier = (tier: Tier) => {
        if (!draft.starsOnly) return;
        const on = draft.starTiers.includes(tier);
        patch({ starTiers: TIERS.map((t) => t.id).filter((t) => (t === tier ? !on : draft.starTiers.includes(t))) });
    };

    const cycle = (id: string) => {
        const next = nextTrope(draft.tropes[Number(id)]);
        const tropes = { ...draft.tropes };
        if (next) tropes[Number(id)] = next;
        else delete tropes[Number(id)];
        patch({ tropes });
    };

    // The list order is not a filter, so Reset keeps it, as resetFilters does.
    const reset = () =>
        setDraft((d) => ({
            ...defaultSettings(),
            region: d.region,
            services: d.services,
            setupComplete: d.setupComplete,
            onAirFirst: d.onAirFirst,
        }));

    const apply = async () => {
        if (busy || noTier) return;
        setBusy(true);
        try {
            // Saved the same way setup saves them.
            await onApply({ ...draft, tropes: cleanTropes(draft.tropes, catalogue), showAnti: hasAnti && draft.showAnti });
        } catch {
            // Home reports the error; let the person try again.
            setBusy(false);
        }
    };

    return (
        <div
            className="lw-app-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="filters-title"
            onClick={(e) => {
                if (!panel.current?.contains(e.target as Node)) onClose();
            }}
        >
            <div className="lw-app-sheet__panel lw-app-filters" ref={panel}>
                <div className="lw-app-filters__grip" aria-hidden="true" {...grip}>
                    <div className="lw-app-filters__handle" />
                </div>
                <div className="lw-app-filters__top">
                    <h2 id="filters-title" className="lw-app-filters__title" tabIndex={-1} ref={heading}>
                        Filters
                    </h2>
                    <button type="button" className="lw-app-linkbtn" onClick={reset}>
                        Reset
                    </button>
                    <button type="button" className="lw-app-filters__close" aria-label="Close filters" onClick={onClose}>
                        <span aria-hidden="true">✕</span>
                    </button>
                </div>

                <div className="lw-app-filters__body">
                    <div className="lw-app-filters__group" role="group" aria-labelledby="filters-order">
                        <h3 className="lw-app-filters__legend" id="filters-order">
                            List order
                        </h3>
                        <Switch
                            label="Show on-air first"
                            checked={draft.onAirFirst}
                            onChange={(v) => patch({ onAirFirst: v })}
                        />
                    </div>

                    <Switch
                        label="Hide shows where a queer character dies"
                        checked={draft.hideQueerDeath}
                        onChange={(v) => patch({ hideQueerDeath: v })}
                    />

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
                        <Switch
                            label="Only show starred shows"
                            checked={draft.starsOnly}
                            onChange={(v) => patch({ starsOnly: v })}
                        />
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

                    <fieldset className="lw-app-filters__group">
                        <legend className="lw-app-filters__legend">Tropes</legend>
                        <p className="lw-app-filters__help">Tap to cycle: Any, Include (must have one), Exclude.</p>
                        <div className="lw-app-tropes">
                            {tropeIds.map((id) => {
                                const choice = draft.tropes[Number(id)];
                                const name = catalogue.terms.tropes[id].name;
                                const state = choice === 'include' ? 'included' : choice === 'exclude' ? 'excluded' : 'any';
                                return (
                                    <button
                                        key={id}
                                        type="button"
                                        className={`lw-app-trope${choice ? ` lw-app-trope--${choice}` : ''}`}
                                        aria-label={`${name}, ${state}`}
                                        onClick={() => cycle(id)}
                                    >
                                        {choice ? <span aria-hidden="true">{choice === 'include' ? '✓' : '✕'}</span> : null}
                                        {name}
                                    </button>
                                );
                            })}
                        </div>
                    </fieldset>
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
