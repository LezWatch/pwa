import type { MouseEvent } from 'react';
import { faceOf } from '../rating/faces';
import { CheckIcon, PlayIcon, XIcon } from '../results/icons';
import type { Marks } from '../results/marks';
import { routePath } from '../router';
import { airingMark, scoreTone, type AiringDay, type AiringMark } from './airing';

/** "✓ Liked", or a grey "× Not for me" pill, under the episode. A rating's face is on the right instead. */
function MarkLine({ line }: { line: NonNullable<AiringMark['line']> }) {
    if (line === 'liked') {
        return (
            <span className="lw-app-tonight__mark lw-app-tonight__mark--liked">
                <CheckIcon />
                Liked
            </span>
        );
    }
    return (
        <span className="lw-app-tonight__mark lw-app-tonight__mark--hidden">
            <XIcon />
            Not for me
        </span>
    );
}

/**
 * The right column: this device's face for the show, if rated and labelled You, above the LWTV score in a ring,
 * boxed as LWTV's.
 * Both take their color from the red-to-green scale; the face's name and the number carry the meaning.
 * No score, an empty ring with a dash.
 */
function Side({ mark, score }: { mark: AiringMark | null; score: number | null }) {
    const value = mark?.rating ?? null;
    const face = value === null ? null : faceOf(value);
    return (
        <span className="lw-app-tonight__side">
            {face ? (
                // Labelled You, as the ring is labelled LWTV, so the face doesn't read as part of LWTV's score.
                // The label is for the eye; a screen reader hears "Your rating: Love" first, then the LWTV score.
                <span className="lw-app-tonight__you">
                    <span className={`lw-app-tonight__face lw-app-tone--${face.value}`} role="img" aria-label={`Your rating: ${face.word}`}>
                        <face.Icon />
                    </span>
                    <span className="lw-app-tonight__you-label" aria-hidden="true">
                        You
                    </span>
                </span>
            ) : null}
            {/* Boxed and labelled LWTV, so it doesn't read as this device's own score. The label is for the
                eye; a screen reader already hears "LWTV score". */}
            <span className="lw-app-tonight__lwtv">
                <span className="lw-app-tonight__lwtv-label" aria-hidden="true">
                    LWTV
                </span>
                <span className={`lw-app-tonight__score${score === null ? '' : ` lw-app-tone--${scoreTone(score)}`}`}>
                    <svg className="lw-app-tonight__ring" viewBox="0 0 36 36" aria-hidden="true" focusable="false">
                        <circle className="lw-app-tonight__ring-track" cx="18" cy="18" r="16" />
                        {score === null ? null : (
                            <circle className="lw-app-tonight__ring-arc" cx="18" cy="18" r="16" pathLength={100} strokeDasharray={`${score} 100`} />
                        )}
                    </svg>
                    {score === null ? (
                        <>
                            <span className="lw-app-visually-hidden">No LWTV score</span>
                            <span className="lw-app-tonight__score-num" aria-hidden="true">
                                –
                            </span>
                        </>
                    ) : (
                        <>
                            <span className="lw-app-visually-hidden">LWTV score </span>
                            <span className="lw-app-tonight__score-num">{score}</span>
                            <span className="lw-app-visually-hidden"> out of 100</span>
                        </>
                    )}
                </span>
            </span>
        </span>
    );
}

/**
 * One section of the week's airings, by the phone's own days: Your shows or Other shows.
 * `days` is already split (see splitWeek); this lists what it's given.
 */
export function OnAir({
    days,
    marks = null,
    onShow,
    id,
    heading,
    empty,
    prefix,
    mine = false,
}: {
    days: AiringDay[];
    /** This device's marks. None show while they're still being read. */
    marks?: Marks | null;
    /**
     * `opener` is the row's own key, `<prefix>:<day>:<index>`, for Back to focus that row again; its Rate it
     * link's is `<prefix>:<day>:<index>:rate`, with `rate` true, to open the show at its rating control.
     */
    onShow(e: MouseEvent<HTMLAnchorElement>, id: number, opener: string, rate?: boolean): void;
    /** The heading's id, for the section's name. */
    id: string;
    heading: string;
    /** The line shown with no days, or null for none (while the device is still being read). */
    empty: string | null;
    /** Keeps each section's openers apart, so Back focuses the row in the section it left. */
    prefix: 'mine' | 'air';
    /** Watch-listed rows: a light accent background. */
    mine?: boolean;
}) {
    return (
        <section className="lw-app-tonight__onair" aria-labelledby={id}>
            <h2 id={id} className="lw-app-tonight__heading">
                {heading}
            </h2>
            {days.length === 0 ? (
                empty === null ? null : <p className="lw-app-tonight__none">{empty}</p>
            ) : (
                days.map((day) => (
                    <div key={day.key} className="lw-app-tonight__day">
                        <h3 className="lw-app-tonight__day-label">{day.label}</h3>
                        {/* Only Tonight is ever empty (withTonight): nothing today, something later. */}
                        {day.rows.length === 0 ? (
                            <p className="lw-app-tonight__none">Nothing new on tonight.</p>
                        ) : (
                            <ul className="lw-app-tonight__rows">
                                {day.rows.map((row, i) => {
                                    const mark = airingMark(marks, row.show.id);
                                    const opener = `${prefix}:${day.key}:${i}`;
                                    const modifiers = `${mine ? ' lw-app-tonight__row--mine' : ''}${mark?.line === 'hidden' ? ' lw-app-tonight__row--hidden' : ''}`;
                                    return (
                                        <li
                                            key={`${row.show.id}-${i}`}
                                            className={mark?.line === 'liked' ? 'lw-app-tonight__item--rate' : undefined}
                                        >
                                            <a
                                                className={`lw-app-tonight__row${modifiers}`}
                                                href={routePath({ name: 'show', id: row.show.id })}
                                                data-opener={opener}
                                                onClick={(e) => onShow(e, row.show.id, opener)}
                                            >
                                                {/* An all-day entry has no slot, so its time is a chip, not a clock time;
                                                    a streaming drop's also has a play mark. */}
                                                <span className={`lw-app-tonight__time${row.allDay ? ' lw-app-tonight__time--all-day' : ''}`}>
                                                    {row.allDayReason === 'streaming' ? <PlayIcon /> : null}
                                                    {row.time}
                                                </span>
                                                <div className="lw-app-tonight__ep">
                                                    <span className="lw-app-tonight__ep-show">{row.show.title}</span>
                                                    <span className="lw-app-tonight__ep-line">
                                                        {[row.episode, row.title, row.station].filter(Boolean).join(' · ')}
                                                    </span>
                                                    {row.service ? (
                                                        <span className="lw-app-tonight__also">
                                                            <CheckIcon />
                                                            {`Also on ${row.service}`}
                                                        </span>
                                                    ) : null}
                                                    {mark?.line ? <MarkLine line={mark.line} /> : null}
                                                </div>
                                                <Side mark={mark} score={row.score} />
                                            </a>
                                            {/* A light nudge for a liked show with no rating: the card's link's
                                                neighbour, not inside it, as TitleSearch's rowAction. */}
                                            {mark?.line === 'liked' ? (
                                                <div className="lw-app-tonight__rate-row">
                                                    <a
                                                        className="lw-app-tonight__rate"
                                                        href={routePath({ name: 'show', id: row.show.id })}
                                                        data-opener={`${opener}:rate`}
                                                        onClick={(e) => onShow(e, row.show.id, `${opener}:rate`, true)}
                                                    >
                                                        Rate it
                                                        <span className="lw-app-visually-hidden">{`: ${row.show.title}`}</span>
                                                    </a>
                                                </div>
                                            ) : null}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                ))
            )}
        </section>
    );
}
