import type { MouseEvent } from 'react';
import { CheckIcon } from '../results/icons';
import { routePath } from '../router';
import type { AiringDay } from './airing';

/** On air this week: every episode airing, by the phone's own days. Not filtered. */
export function OnAir({ days, onShow }: { days: AiringDay[]; onShow(e: MouseEvent<HTMLAnchorElement>, id: number): void }) {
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
                            {day.rows.map((row, i) => (
                                <li key={`${row.show.id}-${i}`}>
                                    <a
                                        className="lw-app-tonight__row"
                                        href={routePath({ name: 'show', id: row.show.id })}
                                        data-show-id={row.show.id}
                                        onClick={(e) => onShow(e, row.show.id)}
                                    >
                                        <span className="lw-app-tonight__time">{row.time}</span>
                                        <span className="lw-app-tonight__ep">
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
                                        </span>
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))
            )}
        </section>
    );
}
