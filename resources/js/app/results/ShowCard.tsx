import type { MouseEvent } from 'react';
import { Badge, ScoreMeter } from '../design';
import type { Face } from '../rating/faces';
import { navigate, routePath, SHOW_FROM_LIST } from '../router';
import { LoveIcon, SkullIcon, StarFillIcon, WatchedIcon } from './icons';
import { WE_LOVE_LABEL, type CardText } from './labels';

/**
 * The card's markup is the design system's own card classes rather than its `Card`, whose title is
 * plain text and can't hold the star beside the name. The whole card is the link to its show.
 */
export function ShowCard({
    id,
    title,
    text,
    mark = null,
    rating = null,
    onOpen,
    note = null,
    openState = SHOW_FROM_LIST,
}: {
    id: number;
    title: string;
    text: CardText;
    /** The watched mark's name ("Watched", "Watched and rated"), or null for none. */
    mark?: string | null;
    /** This device's own rating, shown as its face and word in "Only shows I've rated". */
    rating?: Face | null;
    /** Called just before the show opens, while the list's history entry is still current. */
    onOpen?(): void;
    /** A line after the meta line: why a Tonight list offers this show. */
    note?: string | null;
    /** The history state the show opens with, which says where its Back goes. */
    openState?: object;
}) {
    const space = title.lastIndexOf(' ');
    const head = space === -1 ? '' : title.slice(0, space + 1);
    const tail = space === -1 ? title : title.slice(space + 1);
    const line = (s: string) => (s ? <p className="lw-app-card__line">{s}</p> : null);
    const open = (e: MouseEvent<HTMLAnchorElement>) => {
        // A new tab or window is the browser's to open.
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onOpen?.();
        navigate({ name: 'show', id }, { state: openState });
    };
    return (
        // The link's name reads the title first, then the lines below it.
        <a className="lw-app-card-link" href={routePath({ name: 'show', id })} data-show-id={id} onClick={open}>
            <article className="lw-card">
                <header className="lw-card__header">
                    <h3 className="lw-card__title">
                        {head}
                        {/* The star alone says the tier, by color; its name carries it for screen readers.
                            It stays with the last word so it never wraps onto a line of its own. */}
                        <span className="lw-app-card__tail">
                            {tail}
                            {text.star ? (
                                <StarFillIcon className={`lw-app-titlestar lw-app-titlestar--${text.star}`} label={text.starLabel} />
                            ) : null}
                            {text.weLove ? <LoveIcon className="lw-app-titlelove" label={WE_LOVE_LABEL} /> : null}
                            {text.death ? <SkullIcon className="lw-app-titledeath" label="A queer character dies" /> : null}
                            {mark ? <WatchedIcon className="lw-app-titlewatched" label={mark} /> : null}
                        </span>
                    </h3>
                </header>
                <div className="lw-card__body">
                    {text.meta || text.onAir ? (
                        <p className="lw-app-card__line">
                            {text.meta}
                            {text.onAir ? (
                                <>
                                    {text.meta ? ' ' : null}
                                    <Badge tone="success">on-air</Badge>
                                </>
                            ) : null}
                        </p>
                    ) : null}
                    {line(note ?? '')}
                    {line(text.trope)}
                    {line(text.service)}
                    <ScoreMeter score={text.score} />
                    {text.hasWarning ? line(text.warning) : null}
                    {rating ? (
                        <p className="lw-app-card__line lw-app-card__rating">
                            <span className="lw-app-card__face">
                                <rating.Icon />
                            </span>
                            Your rating: {rating.word}
                        </p>
                    ) : null}
                </div>
            </article>
        </a>
    );
}
