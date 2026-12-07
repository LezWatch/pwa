import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** How far down, in px, the handle has to be dragged before letting go closes the sheet. */
export const SHEET_DRAG_CLOSE = 80;

/**
 * A bottom sheet's keyboard and drag behaviour: Escape closes, Tab and Shift+Tab wrap inside
 * the panel, and dragging the grip down closes it. Shared by the filter sheet and the rate sheet.
 *
 * Spread the returned `grip` props on the handle strip. The gesture starts only there, so it
 * never fights the body's scrolling; keyboard and screen reader users have Escape and the
 * close button instead.
 *
 * `onEscape` is for a sheet with pages: Escape on a sub-page goes back a page, while the
 * handle still closes the whole sheet. It defaults to `onClose`.
 */
export function useSheet(
    panel: RefObject<HTMLElement | null>,
    heading: RefObject<HTMLElement | null>,
    onClose: () => void,
    onEscape: () => void = onClose,
) {
    /** Where the handle drag started, or null when there is none. */
    const dragFrom = useRef<number | null>(null);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onEscape();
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
    }, [onEscape, panel, heading]);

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
        onPointerDown(e: PointerEvent<HTMLElement>) {
            if (!e.isPrimary) return;
            dragFrom.current = e.clientY;
            // Follow the finger with no lag; the snap back on release animates.
            if (panel.current) panel.current.style.transition = 'none';
            // Not in jsdom.
            e.currentTarget.setPointerCapture?.(e.pointerId);
        },
        onPointerMove(e: PointerEvent<HTMLElement>) {
            if (dragFrom.current === null || !panel.current) return;
            panel.current.style.transform = `translateY(${dragged(e.clientY)}px)`;
        },
        onPointerUp(e: PointerEvent<HTMLElement>) {
            if (dragFrom.current === null) return;
            endDrag(dragged(e.clientY) >= SHEET_DRAG_CLOSE);
        },
        onPointerCancel() {
            if (dragFrom.current !== null) endDrag(false);
        },
    };

    return { grip };
}
