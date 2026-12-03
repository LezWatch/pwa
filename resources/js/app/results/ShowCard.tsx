import { Badge, ScoreMeter } from '../design';
import { SkullIcon, StarFillIcon } from './icons';
import type { CardText } from './labels';

/**
 * Built from the design system's card classes rather than its `Card`, whose title is plain text and
 * can't hold the star beside the name.
 */
export function ShowCard({ title, text }: { title: string; text: CardText }) {
    const space = title.lastIndexOf(' ');
    const head = space === -1 ? '' : title.slice(0, space + 1);
    const tail = space === -1 ? title : title.slice(space + 1);
    const line = (s: string) => (s ? <p className="lw-app-card__line">{s}</p> : null);
    return (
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
                        {text.death ? <SkullIcon className="lw-app-titledeath" label="A queer character dies" /> : null}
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
                {line(text.trope)}
                {line(text.service)}
                <ScoreMeter score={text.score} />
                {line(text.warning)}
            </div>
        </article>
    );
}
