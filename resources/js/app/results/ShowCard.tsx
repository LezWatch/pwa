import { Card, ScoreMeter } from '../design';
import { StarFillIcon } from './icons';
import type { CardText } from './labels';

export function ShowCard({ title, text }: { title: string; text: CardText }) {
    const line = (s: string) => (s ? <p className="lw-app-card__line">{s}</p> : null);
    return (
        <Card title={title}>
            {line(text.meta)}
            {line(text.trope)}
            {text.service || text.starLabel ? (
                <p className="lw-app-card__line">
                    {text.service ? `${text.service} · ` : null}
                    {/* The icon only adds color; the words say the tier. */}
                    {text.star ? <StarFillIcon className={`lw-app-star lw-app-star--${text.star}`} /> : null}
                    {text.starLabel}
                </p>
            ) : null}
            <ScoreMeter score={text.score} />
            {line(text.warning)}
        </Card>
    );
}
