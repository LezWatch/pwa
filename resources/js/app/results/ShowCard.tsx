import { Card, ScoreMeter } from '../design';
import { StarFillIcon } from './icons';
import type { CardText } from './labels';

export function ShowCard({ title, text }: { title: string; text: CardText }) {
    const line = (s: string) => (s ? <p className="lw-app-card__line">{s}</p> : null);
    return (
        <Card title={title}>
            {line(text.meta)}
            {line(text.trope)}
            {text.service || text.star ? (
                <p className="lw-app-card__line">
                    {text.service}
                    {/* The star alone says the tier, by color; its name carries it for screen readers. */}
                    {text.star ? (
                        <>
                            {text.service ? ' · ' : null}
                            <StarFillIcon className={`lw-app-star lw-app-star--${text.star}`} label={text.starLabel} />
                        </>
                    ) : null}
                </p>
            ) : null}
            <ScoreMeter score={text.score} />
            {line(text.warning)}
        </Card>
    );
}
