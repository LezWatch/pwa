import type { MouseEvent } from 'react';
import { backToList, navigate, type Route } from '../router';
import { GlobeIcon, SettingsIcon, SlidersIcon, TvIcon } from './icons';

/** Asks Home to open the filter sheet once it has the list: how Filters works from Settings. */
export const OPEN_FILTERS_STATE = { openFilters: true } as const;

export function BottomNav({
    current,
    onFilters,
    filtersDisabled = false,
}: {
    /** 'show' is a show's detail screen: part of Shows, so Shows is marked current there. */
    current: 'shows' | 'show' | 'settings';
    /** On Shows, Filters opens the sheet in place. Elsewhere it goes to Shows and opens it there. */
    onFilters?(from: HTMLElement): void;
    /** The sheet can't open before the list loads; say so rather than do nothing. */
    filtersDisabled?: boolean;
}) {
    const go = (route: Route, state?: unknown) => (e: MouseEvent) => {
        e.preventDefault();
        navigate(route, { state });
    };
    const here = (screen: 'shows' | 'settings') =>
        current === screen || (screen === 'shows' && current === 'show') ? 'page' : undefined;
    const onShows = (e: MouseEvent) => {
        e.preventDefault();
        if (current === 'show') backToList();
        else if (current !== 'shows') navigate({ name: 'home' });
    };

    return (
        <nav aria-label="Main" className="lw-app-nav">
            <a
                href="/"
                aria-current={here('shows')}
                className="lw-app-nav__item"
                onClick={onShows}
            >
                <TvIcon />
                Shows
            </a>
            <button
                type="button"
                className="lw-app-nav__item"
                aria-disabled={filtersDisabled || undefined}
                onClick={(e) =>
                    onFilters ? onFilters(e.currentTarget) : navigate({ name: 'home' }, { state: OPEN_FILTERS_STATE })
                }
            >
                <SlidersIcon />
                Filters
            </button>
            <a
                href="/setup/1"
                className="lw-app-nav__item"
                onClick={go({ name: 'setup', step: 1 }, current === 'settings' ? { from: 'settings' } : undefined)}
            >
                <GlobeIcon />
                Region
            </a>
            <a
                href="/settings"
                aria-current={here('settings')}
                className="lw-app-nav__item"
                onClick={current === 'settings' ? (e) => e.preventDefault() : go({ name: 'settings' })}
            >
                <SettingsIcon />
                Settings
            </a>
        </nav>
    );
}
