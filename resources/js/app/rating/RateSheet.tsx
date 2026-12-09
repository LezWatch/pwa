import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
    getOrCreateIdentity,
    KeyUnsupportedError,
    noteFeature,
    RatingsApiError,
    sendRating,
    setRating,
    type RatingValue,
} from '../../store';
import { Alert, Button } from '../design';
import { useReport } from '../errors';
import { LockIcon } from '../results/icons';
import { Switch } from '../ui/Switch';
import { useSheet } from '../ui/useSheet';
import { FACES } from './faces';

export interface RateSheetProps {
    showId: number;
    title: string;
    /** The rating this device holds for the show, if any: the sheet starts on it. */
    current: RatingValue | null;
    /** The vote reached the server and is stored on the device. The sheet is done. */
    onSaved(value: RatingValue): void;
    /** The Watched switch was turned off. The show screen takes the rating back and closes the sheet. */
    onUnwatch(): void;
    onClose(): void;
}

/**
 * `rate` is C2. `sending` is C2 with Save busy. `checking` and `failed` are C3, the
 * first-rating check: the enrollment puzzle, which runs only when the server doesn't
 * know this device's key yet.
 */
type Phase = 'rate' | 'sending' | 'checking' | 'failed';

/** What to say when a vote didn't get through, outside the first-rating check. */
export function sendError(e: unknown): string | null {
    if (e instanceof KeyUnsupportedError) {
        return "This browser can't make the anonymous key that ratings need. Try a newer browser.";
    }
    if (!(e instanceof RatingsApiError)) return null;
    if (e.status === 429) return 'Too many ratings from here just now. Wait a few minutes and try again.';
    if (e.status === null) return "We couldn't reach LezWatch.TV. Check your connection and try again.";
    return 'Something went wrong sending your rating. Try again later.';
}

/** C2, the rate sheet, and C3, the first-rating check it runs into on a device's first rating. */
export function RateSheet({ showId, title, current, onSaved, onUnwatch, onClose }: RateSheetProps) {
    const report = useReport();
    const panel = useRef<HTMLDivElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const [value, setValue] = useState<RatingValue | null>(current);
    const [phase, setPhase] = useState<Phase>('rate');
    const [error, setError] = useState<string | null>(null);
    /** Stops the vote in flight, if it hasn't been sent yet. */
    const inFlight = useRef<AbortController | null>(null);

    // Closing, however it happens, stops a vote that hasn't gone out: Cancel means not sent.
    const close = useCallback(() => {
        inFlight.current?.abort();
        onClose();
    }, [onClose]);
    const { grip } = useSheet(panel, heading, close);

    useEffect(() => () => inFlight.current?.abort(), []);

    // Each view's heading takes focus, so a screen reader hears where it is. A layout
    // effect, so focus moves in the same commit as the new view: React 19 can run a
    // passive effect after the view is already on screen.
    useLayoutEffect(() => {
        if (phase !== 'sending') heading.current?.focus();
    }, [phase]);

    const save = async () => {
        if (value === null || phase === 'sending' || phase === 'checking') return;
        const controller = new AbortController();
        inFlight.current = controller;
        let checked = false;
        setError(null);
        setPhase('sending');
        try {
            const identity = await getOrCreateIdentity();
            await sendRating(identity, showId, value, {
                signal: controller.signal,
                onCheck() {
                    checked = true;
                    setPhase('checking');
                },
            });
            await setRating(showId, value);
            void noteFeature('rated');
            onSaved(value);
        } catch (e) {
            // Closed or cancelled: the sheet is gone, and nothing was sent.
            if (controller.signal.aborted) return;
            if (checked) {
                setPhase('failed');
                return;
            }
            const message = sendError(e);
            if (message === null) report(e);
            setError(message);
            setPhase('rate');
        } finally {
            if (inFlight.current === controller) inFlight.current = null;
        }
    };

    const first = phase === 'checking' || phase === 'failed';

    return (
        <div
            className="lw-app-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rate-title"
            onClick={(e) => {
                if (!panel.current?.contains(e.target as Node)) close();
            }}
        >
            <div className="lw-app-sheet__panel lw-app-ratesheet" ref={panel}>
                <div className="lw-app-filters__grip" aria-hidden="true" {...grip}>
                    <div className="lw-app-filters__handle" />
                </div>
                <div className="lw-app-ratesheet__top">
                    <h2 id="rate-title" className="lw-app-filters__title" tabIndex={-1} ref={heading}>
                        {first ? 'First rating' : 'Rate this show'}
                    </h2>
                    <button type="button" className="lw-app-filters__close" aria-label="Close" onClick={close}>
                        <span aria-hidden="true">✕</span>
                    </button>
                </div>

                {phase === 'checking' ? (
                    <div className="lw-app-ratesheet__body">
                        <h3 className="lw-app-ratesheet__check" id="rate-check">
                            Checking you're a real person
                        </h3>
                        {/* No percentage: the puzzle can't say how far along it is. */}
                        <div className="lw-app-ratesheet__progress" role="progressbar" aria-labelledby="rate-check">
                            <div className="lw-app-ratesheet__bar" />
                        </div>
                        <p className="lw-app-small">
                            This happens once, before your first rating is sent. No name or email.
                        </p>
                        <Button variant="outline" onClick={close}>
                            Cancel
                        </Button>
                    </div>
                ) : phase === 'failed' ? (
                    <div className="lw-app-ratesheet__body">
                        <Alert tone="danger" label="Check failed">
                            We couldn't confirm you're a real person. Your rating hasn't been sent. Check your
                            connection and try again.
                        </Alert>
                        <Button onClick={save}>Retry</Button>
                        <Button variant="outline" onClick={close}>
                            Cancel
                        </Button>
                    </div>
                ) : (
                    <div className="lw-app-ratesheet__body">
                        <p className="lw-app-ratesheet__show">{title}</p>
                        <Switch
                            label="Watched"
                            description="You can only rate shows you've watched."
                            checked
                            disabled={phase === 'sending'}
                            onChange={onUnwatch}
                        />
                        <fieldset className="lw-app-ratesheet__values">
                            <legend className="lw-app-visually-hidden">Your rating</legend>
                            <div className="lw-app-ratesheet__row">
                                {FACES.map(({ value: v, word, Icon }) => (
                                    <label key={v} className="lw-app-ratesheet__value">
                                        <input
                                            type="radio"
                                            name="rating"
                                            value={v}
                                            aria-label={word}
                                            checked={value === v}
                                            disabled={phase === 'sending'}
                                            onChange={() => setValue(v)}
                                        />
                                        <Icon />
                                        <span className="lw-app-ratesheet__word" aria-hidden="true">
                                            {word}
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                        {error ? (
                            <Alert tone="danger" label="Not sent">
                                {error}
                            </Alert>
                        ) : null}
                        <Button onClick={save} disabled={value === null || phase === 'sending'}>
                            {phase === 'sending' ? 'Saving…' : 'Save'}
                        </Button>
                        <p className="lw-app-ratesheet__note">You can change your rating any time.</p>
                        <p className="lw-app-ratesheet__note lw-app-ratesheet__note--muted">
                            <LockIcon /> Sent with an anonymous key. No name or email.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
}
