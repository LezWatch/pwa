import type { MouseEvent } from 'react';
import { backToList, leaveSearch, navigate, SHOW_FROM_TONIGHT, type Route } from '../router';
import { HelpIcon, MoonIcon, SettingsIcon, SlidersIcon, TvIcon } from './icons';

/** Asks Home to open the filter sheet once it has the list: how Filters works from Settings. */
export const OPEN_FILTERS_STATE = { openFilters: true } as const;

export function BottomNav({
    current,
    onFilters,
    filtersDisabled = false,
}: {
    /**
     * 'show' is a show's detail screen: part of Shows, so Shows is marked current there.
     * 'not-for-me' is part of Settings the same way, and its Settings tab goes back there.
     * 'search' is part of Shows too, and its Shows tab goes back to the list it came from.
     * 'tonight-list' is Something new or A comfort rewatch: part of Tonight, and its tab goes back there.
     */
    current: 'tonight' | 'tonight-list' | 'shows' | 'show' | 'search' | 'settings' | 'not-for-me' | 'help';
    /** On Shows, Filters opens the sheet in place. Elsewhere it goes to Shows and opens it there. */
    onFilters?(from: HTMLElement): void;
    /** The sheet can't open before the list loads; say so rather than do nothing. */
    filtersDisabled?: boolean;
}) {
    const go = (route: Route) => (e: MouseEvent) => {
        e.preventDefault();
        navigate(route);
    };
    const here = (screen: 'tonight' | 'shows' | 'help' | 'settings') =>
        current === screen ||
        (screen === 'tonight' && current === 'tonight-list') ||
        (screen === 'shows' && (current === 'show' || current === 'search')) ||
        (screen === 'settings' && current === 'not-for-me')
            ? 'page'
            : undefined;
    const onTonight = (e: MouseEvent) => {
        e.preventDefault();
        if (current === 'tonight') return;
        // Opened from Tonight, going back restores its entry; otherwise there may be none behind.
        if (current === 'tonight-list' && (history.state as { from?: unknown } | null)?.from === SHOW_FROM_TONIGHT.from) {
            history.back();
        } else navigate({ name: 'tonight' });
    };
    const onShows = (e: MouseEvent) => {
        e.preventDefault();
        if (current === 'show') backToList();
        else if (current === 'search') leaveSearch();
        else if (current !== 'shows') navigate({ name: 'shows' });
    };

    return (
        <nav aria-label="Main" className="lw-app-nav">
            <a href="/" aria-current={here('tonight')} className="lw-app-nav__item" onClick={onTonight}>
                <MoonIcon />
                This week
            </a>
            <a
                href="/shows"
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
                    onFilters ? onFilters(e.currentTarget) : navigate({ name: 'shows' }, { state: OPEN_FILTERS_STATE })
                }
            >
                <SlidersIcon />
                Filters
            </button>
            <a
                href="/settings"
                aria-current={here('settings')}
                className="lw-app-nav__item"
                onClick={current === 'settings' ? (e) => e.preventDefault() : go({ name: 'settings' })}
            >
                <SettingsIcon />
                Settings
            </a>
            <a
                href="/help"
                aria-current={here('help')}
                className="lw-app-nav__item"
                onClick={current === 'help' ? (e) => e.preventDefault() : go({ name: 'help' })}
            >
                <HelpIcon />
                Help
            </a>
        </nav>
    );
}
