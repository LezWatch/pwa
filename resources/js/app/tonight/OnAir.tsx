import type { MouseEvent } from 'react';
import { ScoreMeter } from '../design';
import { faceOf } from '../rating/faces';
import { CheckIcon } from '../results/icons';
import type { Marks } from '../results/marks';
import { routePath } from '../router';
import { airingMark, type AiringDay, type AiringMark } from './airing';

/** "Your rating: Like" with its face, as on a rated list's cards; "✓ Liked"; or a muted "Not for me". */
function MarkLine({ mark }: { mark: AiringMark }) {
    if (mark.kind === 'rated') {
        const { word, Icon } = faceOf(mark.value);
        return (
            <span className="lw-app-tonight__mark">
                <span className="lw-app-tonight__face">
                    <Icon />
                </span>
                Your rating: {word}
            </span>
        );
    }
    if (mark.kind === 'liked') {
        return (
            <span className="lw-app-tonight__mark lw-app-tonight__mark--liked">
                <CheckIcon />
                Liked
            </span>
        );
    }
    return <span className="lw-app-tonight__mark lw-app-tonight__mark--hidden">Not for me</span>;
}

/** On air this week: every episode airing, by the phone's own days. Not filtered. */
export function OnAir({
    days,
    marks = null,
    onShow,
}: {
    days: AiringDay[];
    /** This device's marks. None show while they're still being read. */
    marks?: Marks | null;
    /** `opener` is the row's own key, `air:<day>:<index>`, for Back to focus that row again. */
    onShow(e: MouseEvent<HTMLAnchorElement>, id: number, opener: string): void;
}) {
    return (
        <section className="lw-app-tonight__onair" aria-labelledby="lw-app-tonight-onair">
            <h2 id="lw-app-tonight-onair" className="lw-app-tonight__heading">
                On air this week
            </h2>
            {days.length === 0 ? (
                <p className="lw-app-tonight__none">Nothing airing this week that we track.</p>
            ) : (
                days.map((day) => (
                    <div key={day.key} className="lw-app-tonight__day">
                        <h3 className="lw-app-tonight__day-label">{day.label}</h3>
                        <ul className="lw-app-tonight__rows">
                            {day.rows.map((row, i) => {
                                const mark = airingMark(marks, row.show.id);
                                return (
                                    <li key={`${row.show.id}-${i}`}>
                                        <a
                                            className="lw-app-tonight__row"
                                            href={routePath({ name: 'show', id: row.show.id })}
                                            data-opener={`air:${day.key}:${i}`}
                                            onClick={(e) => onShow(e, row.show.id, `air:${day.key}:${i}`)}
                                        >
                                            <span className="lw-app-tonight__time">{row.time}</span>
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
                                                <ScoreMeter score={row.score} label="LWTV score" />
                                                {mark ? <MarkLine mark={mark} /> : null}
                                            </div>
                                        </a>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                ))
            )}
        </section>
    );
}
