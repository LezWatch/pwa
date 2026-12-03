import { useEffect, useRef, useState } from 'react';
import { isDeletePending, wipeEverything, whenWipeFinishes } from '../../store';
import { deleteServerData } from '../data';
import { useReport } from '../errors';
import { reload } from '../reload';

/** How long a delete may wait on another tab before the dialog says why. */
const SLOW_MS = 3000;

/** C4's delete confirmation. Confirming wipes this device and starts setup again. */
export function DeleteDialog({ onClose }: { onClose(): void }) {
    const report = useReport();
    const cancel = useRef<HTMLButtonElement>(null);
    const started = useRef(false);
    const [deleting, setDeleting] = useState(false);
    const [waiting, setWaiting] = useState(false);
    const [slow, setSlow] = useState(false);

    useEffect(() => {
        cancel.current?.focus();
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !started.current) onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    // Counted from when the wipe is left waiting on another tab, not from the tap:
    // a slow server step (#19) is not a reason to close other tabs.
    useEffect(() => {
        if (!waiting) return;
        const timer = setTimeout(() => setSlow(true), SLOW_MS);
        return () => clearTimeout(timer);
    }, [waiting]);

    const confirm = async () => {
        // A ref, not state: a double tap lands before React re-renders.
        if (started.current) return;
        started.current = true;
        setDeleting(true);
        try {
            await deleteServerData();
            await wipeEverything();
            // The data is gone once the wipe resolves; land on setup when the page comes back.
            history.replaceState(null, '', '/');
            // Another tab may still hold the database open; it is told to let go.
            if (isDeletePending()) setWaiting(true);
            await whenWipeFinishes();
            reload();
        } catch (e) {
            report(e);
        }
    };

    return (
        <div
            className="lw-app-sheet lw-app-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-title"
            aria-describedby="delete-body"
        >
            <div className="lw-app-sheet__panel">
                <h2 id="delete-title" className="lw-app-setup__h2">
                    Delete everything?
                </h2>
                <p id="delete-body">
                    This removes your filters, watched list and ratings from this device. This can't be undone.
                </p>
                <div role="status" className="lw-app-small">
                    {deleting ? <p>Deleting…</p> : null}
                    {slow ? <p>Close other LezWatch tabs to finish.</p> : null}
                </div>
                <button type="button" className="lw-app-danger" onClick={() => void confirm()} disabled={deleting}>
                    Delete everything
                </button>
                <button
                    ref={cancel}
                    type="button"
                    className="lw-btn lw-btn--outline"
                    onClick={onClose}
                    disabled={deleting}
                >
                    Cancel
                </button>
            </div>
        </div>
    );
}
