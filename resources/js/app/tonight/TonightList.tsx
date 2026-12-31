// What Something new and A comfort rewatch share: the frame, and keeping their place.
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Alert } from '../design';
import { BottomNav } from '../results/BottomNav';
import { BackIcon } from '../results/icons';
import { navigate, routePath, SHOW_FROM_TONIGHT } from '../router';

/** Kept in the list's own history entry when a show opens, so Back from it brings this back. */
interface Place {
    shown: number;
    scrollY: number;
    showId: number;
}

function savedPlace(): Place | null {
    const p = (history.state as { tonightList?: Partial<Place> } | null)?.tonightList;
    if (!p) return null;
    const { shown, scrollY, showId } = p;
    if (!Number.isSafeInteger(shown) || !Number.isFinite(scrollY) || !Number.isSafeInteger(showId)) return null;
    return { shown: shown as number, scrollY: Math.max(0, scrollY as number), showId: showId as number };
}

/** A plain left click; a new tab or window is the browser's to open. */
export const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/**
 * The list's place. `ready` is whether its cards are on screen: once they are, the scroll and
 * the opened card's focus come back. `keep` saves the place, just before a show opens.
 */
export function useListPlace(main: RefObject<HTMLElement | null>, ready: boolean) {
    // Read once, on mount.
    const [initial] = useState(savedPlace);
    const place = useRef(initial);

    // Before paint, so the list doesn't flash at the top first.
    useLayoutEffect(() => {
        const p = place.current;
        if (!ready || !p) return;
        place.current = null;
        main.current?.querySelector<HTMLElement>(`[data-show-id="${p.showId}"]`)?.focus({ preventScroll: true });
        window.scrollTo(0, p.scrollY);
    }, [main, ready]);

    const keep = (showId: number, shown: number) => {
        const tonightList: Place = { shown, scrollY: window.scrollY, showId };
        history.replaceState({ ...(history.state as object | null), tonightList }, '', location.pathname);
    };

    return { initialShown: initial?.shown, keep };
}

/** The back link to This week, the title, and the list under them. */
export function TonightList({
    title,
    line,
    offline,
    main,
    children,
}: {
    title: string;
    /** Under the title, once there's something to count. */
    line?: string | null;
    /** Offline with no show list yet. */
    offline: boolean;
    main: RefObject<HTMLElement | null>;
    children: ReactNode;
}) {
    const back = (e: MouseEvent) => {
        if (!plain(e)) return;
        e.preventDefault();
        // Opened from Tonight, going back restores its entry; otherwise there may be none behind.
        if ((history.state as { from?: unknown } | null)?.from === SHOW_FROM_TONIGHT.from) history.back();
        else navigate({ name: 'tonight' });
    };

    return (
        <main className="lw-app-tonight-list lw-app-has-nav" ref={main}>
            <header>
                <a href={routePath({ name: 'tonight' })} className="lw-app-tonight__back" onClick={back} aria-label="Back to This week">
                    <BackIcon />
                    This week
                </a>
                <h1 className="lw-app-home__title">{title}</h1>
                {line ? <p className="lw-app-home__sub">{line}</p> : null}
            </header>

            {offline ? (
                <Alert tone="warning" label="Offline">
                    You're offline, and the show list hasn't downloaded yet. Connect once to see your shows.
                </Alert>
            ) : null}

            {children}

            <BottomNav current="tonight-list" />
        </main>
    );
}
