import { vibeOf } from '../rating/faces';
import { PopcornIcon } from './icons';

/** What the aggregates endpoint (#18) gives per show, once there are enough ratings to show. */
export interface ViewerScoreData {
    /** Mean of the 1 to 5 ratings, shown as the nearest face. */
    average: number;
    count: number;
}

const num = (n: number) => n.toLocaleString('en-US');

/**
 * The viewers' own score, kept apart from the LWTV score. `null` means too few
 * ratings to show (or none fetched yet): the server decides the minimum, so a
 * score that arrives here is always shown.
 */
export function ViewerScore({ score }: { score: ViewerScoreData | null }) {
    return (
        <section className="lw-app-viewer" aria-labelledby="viewer-score-label">
            <span className="lw-app-viewer__icon">
                <PopcornIcon />
            </span>
            <div className="lw-app-viewer__text">
                <h2 id="viewer-score-label" className="lw-app-viewer__label">
                    Viewer score
                </h2>
                {score ? (
                    <p className="lw-app-viewer__line">
                        <Vibe average={score.average} />
                        <span className="lw-app-viewer__count">
                            {' · '}
                            {num(score.count)} {score.count === 1 ? 'rating' : 'ratings'}
                        </span>
                    </p>
                ) : (
                    <>
                        <p className="lw-app-viewer__value">Not enough ratings yet</p>
                        <p className="lw-app-viewer__note">A score shows once more people have rated this show.</p>
                    </>
                )}
            </div>
        </section>
    );
}

function Vibe({ average }: { average: number }) {
    const { word, Icon } = vibeOf(average);
    return (
        <span className="lw-app-viewer__value lw-app-viewer__vibe">
            <Icon />
            {word}
        </span>
    );
}
