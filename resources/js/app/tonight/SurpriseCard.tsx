import type { MouseEvent } from 'react';
import { routePath } from '../router';
import type { Show } from '../types';

/** The card under Surprise me: one pick, or word that the pool is empty. */
export function SurpriseCard({
    id,
    pick,
    only,
    onShow,
    onTryAnother,
    onFilters,
}: {
    /** For the Surprise me button's aria-controls. */
    id: string;
    /** null for an empty pool. */
    pick: { show: Show; meta: string } | null;
    /** The pool holds just this show, so Try another can only pick it again. */
    only: boolean;
    onShow(e: MouseEvent<HTMLAnchorElement>, id: number): void;
    onTryAnother(): void;
    onFilters(e: MouseEvent<HTMLAnchorElement>): void;
}) {
    if (!pick) {
        return (
            <div id={id} className="lw-app-tonight__surprise lw-app-tonight__surprise--empty">
                <p className="lw-app-tonight__surprise-meta">Nothing on your services matches your filters.</p>
                <a href={routePath({ name: 'shows' })} className="lw-btn lw-btn--outline" onClick={onFilters}>
                    Filters
                </a>
            </div>
        );
    }
    const { show, meta } = pick;
    return (
        <div id={id} className="lw-app-tonight__surprise">
            {/* Announced as it changes, so Try another says what it picked. */}
            <h3 className="lw-app-tonight__surprise-title" aria-live="polite">
                {show.title}
            </h3>
            <div className="lw-app-tonight__surprise-body">
                {meta ? <p className="lw-app-tonight__surprise-meta">{meta}</p> : null}
                {only ? <p className="lw-app-tonight__surprise-meta">It's the only show on your services that matches.</p> : null}
                <div className="lw-app-tonight__surprise-actions">
                    <a
                        href={routePath({ name: 'show', id: show.id })}
                        className="lw-btn lw-btn--solid"
                        data-see-show
                        data-show-id={show.id}
                        onClick={(e) => onShow(e, show.id)}
                    >
                        See the show
                    </a>
                    <button type="button" className="lw-btn lw-btn--outline" onClick={onTryAnother}>
                        Try another
                    </button>
                </div>
            </div>
        </div>
    );
}
