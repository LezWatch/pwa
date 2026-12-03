import { Card } from '../design';
import type { CardText } from './labels';

export function ShowCard({ title, text }: { title: string; text: CardText }) {
    const line = (s: string) => (s ? <p className="lw-app-card__line">{s}</p> : null);
    return (
        <Card title={title}>
            {line(text.meta)}
            {line(text.serviceStar)}
            <p className="lw-app-card__line">
                {text.score === null ? (
                    <span className="lw-app-card__score">N/A</span>
                ) : (
                    <>
                        <span className="lw-app-card__score">{text.score}</span>{' '}
                        / 100
                    </>
                )}
            </p>
            {line(text.warning)}
        </Card>
    );
}
