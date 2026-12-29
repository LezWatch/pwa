import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isDeletePending, listRatings, RatingsApiError, wipeEverything, whenWipeFinishes } from '../../store';
import { deleteServerData } from '../data';
import { useReport } from '../errors';
import { reload } from '../reload';

/** How long a delete may wait on another tab before the dialog says why. */
const SLOW_MS = 3000;

/**
 * Why the server delete failed, which decides the copy and whether "Try again" shows.
 * `unconfirmed`: no answer came back (a timeout, or offline). The two look the same to
 * the client, and either may have reached the server, so the delete may have landed.
 * `busy`: the server answered with a 429 or a 5xx; another try can work.
 * `refused`: retrying can't help (invalid_signature, a clock_skew that outlived the
 * re-sign, an answer of the wrong shape). Only "Delete from this phone only" is offered.
 */
type Failure = 'unconfirmed' | 'busy' | 'refused';

/** "rating" for one, "ratings" for any other count, "rating(s)" when the count couldn't be read. */
function ratingWord(count: number | null): string {
    if (count === null) return 'rating(s)';
    return count === 1 ? 'rating' : 'ratings';
}

const FAILURE_COPY: Record<Failure, (ratings: number | null) => string> = {
    unconfirmed: (ratings) =>
        `We're sorry, our robots aren't able to confirm your ${ratingWord(ratings)} ${ratings === 1 ? 'was' : 'were'} deleted from our server.`,
    busy: () => 'Our robots were unable to delete your ratings right now. Please try again in a minute.',
    refused: () =>
        'Our robots were totally unable to delete your ratings. You can delete everything on your phone, and your rating data is totally anonymized so no one will know.',
};

function failureOf(e: RatingsApiError): Failure {
    if (!e.retryable) return 'refused';
    return e.status === null ? 'unconfirmed' : 'busy';
}

/**
 * C4's delete confirmation. Confirming deletes this device's ratings from the server,
 * then wipes this device and starts setup again. If the server step fails the device
 * is not wiped: the person can delete from this phone only, or try again when that
 * can help.
 */
export function DeleteDialog({ onClose }: { onClose(): void }) {
    const report = useReport();
    const cancel = useRef<HTMLButtonElement>(null);
    const tryAgain = useRef<HTMLButtonElement>(null);
    const phoneOnly = useRef<HTMLButtonElement>(null);
    const started = useRef(false);
    const [deleting, setDeleting] = useState(false);
    const [waiting, setWaiting] = useState(false);
    const [slow, setSlow] = useState(false);
    // How many times the server delete has failed, and why it last did. Once it has, the choices stay.
    const [failures, setFailures] = useState(0);
    const [failure, setFailure] = useState<Failure | null>(null);
    // Ratings on this device, for the plural in the failure copy. Null if they couldn't be read.
    const [ratingCount, setRatingCount] = useState<number | null>(null);

    useEffect(() => {
        cancel.current?.focus();
    }, []);

    // After a failure, land on the choice most people want (or the only one). A layout
    // effect, so focus moves in the same commit that shows the choices: React 19 can run a
    // passive effect after the new buttons are already on screen.
    useLayoutEffect(() => {
        if (failures > 0) (tryAgain.current ?? phoneOnly.current)?.focus();
    }, [failures]);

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

    /** `withServer` false is "Delete from this phone only": the same wipe, no server step. */
    const confirm = async (withServer: boolean) => {
        // A ref, not state: a double tap lands before React re-renders.
        if (started.current) return;
        started.current = true;
        setDeleting(true);
        try {
            if (withServer) {
                try {
                    await deleteServerData();
                } catch (e) {
                    if (!(e instanceof RatingsApiError)) throw e;
                    // Expected, and handled here: nothing is wiped until the person chooses.
                    const count = await listRatings().then(
                        (all) => all.length,
                        () => null,
                    );
                    started.current = false;
                    setRatingCount(count);
                    setDeleting(false);
                    setFailure(failureOf(e));
                    setFailures((n) => n + 1);
                    return;
                }
            }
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
                    This removes your filters, watched list, ratings, and Liked and Not for me marks from this device, and deletes your ratings
                    from our server. This cannot be undone.
                </p>
                <div role="status" className="lw-app-small">
                    {deleting ? <p>Deleting…</p> : null}
                    {failure && !deleting ? <p>{FAILURE_COPY[failure](ratingCount)}</p> : null}
                    {slow ? <p>Close other LezWatch tabs to finish.</p> : null}
                </div>
                {failure ? (
                    <>
                        {failure !== 'refused' ? (
                            <button
                                ref={tryAgain}
                                type="button"
                                className="lw-app-danger"
                                onClick={() => void confirm(true)}
                                disabled={deleting}
                            >
                                Try again
                            </button>
                        ) : null}
                        <button
                            ref={phoneOnly}
                            type="button"
                            className="lw-app-danger"
                            onClick={() => void confirm(false)}
                            disabled={deleting}
                        >
                            Delete from this phone only
                        </button>
                    </>
                ) : (
                    <button type="button" className="lw-app-danger" onClick={() => void confirm(true)} disabled={deleting}>
                        Delete everything
                    </button>
                )}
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
