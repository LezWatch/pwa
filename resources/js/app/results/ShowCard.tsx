import type { MouseEvent } from 'react';
import { Card, ScoreMeter } from '../design';
import { navigate, routePath, SHOW_FROM_LIST } from '../router';
import type { CardText } from './labels';

export function ShowCard({
    id,
    title,
    text,
    onOpen,
}: {
    id: number;
    title: string;
    text: CardText;
    /** Called just before the show opens, while the list's history entry is still current. */
    onOpen?(): void;
}) {
    const line = (s: string) => (s ? <p className="lw-app-card__line">{s}</p> : null);
    const open = (e: MouseEvent<HTMLAnchorElement>) => {
        // A new tab or window is the browser's to open.
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onOpen?.();
        navigate({ name: 'show', id }, { state: SHOW_FROM_LIST });
    };
    return (
        // The whole card is the link, so its name reads title first, then the lines below it.
        <a className="lw-app-card-link" href={routePath({ name: 'show', id })} data-show-id={id} onClick={open}>
            <Card title={title}>
                {line(text.meta)}
                {line(text.trope)}
                {line(text.serviceStar)}
                <ScoreMeter score={text.score} />
                {line(text.warning)}
            </Card>
        </a>
    );
}
