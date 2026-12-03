import { navigate } from '../router';
import { GlobeIcon, SlidersIcon, TvIcon } from './icons';

export function BottomNav({
    onFilters,
    filtersDisabled = false,
}: {
    onFilters(from: HTMLElement): void;
    /** The sheet can't open before the list loads; say so rather than do nothing. */
    filtersDisabled?: boolean;
}) {
    return (
        <nav aria-label="Main" className="lw-app-nav">
            <a href="/" aria-current="page" className="lw-app-nav__item" onClick={(e) => e.preventDefault()}>
                <TvIcon />
                Shows
            </a>
            <button
                type="button"
                className="lw-app-nav__item"
                aria-disabled={filtersDisabled || undefined}
                onClick={(e) => onFilters(e.currentTarget)}
            >
                <SlidersIcon />
                Filters
            </button>
            <a
                href="/setup/1"
                className="lw-app-nav__item"
                onClick={(e) => {
                    e.preventDefault();
                    navigate({ name: 'setup', step: 1 });
                }}
            >
                <GlobeIcon />
                Region
            </a>
        </nav>
    );
}
