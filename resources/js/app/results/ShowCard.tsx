import { Card, ScoreMeter } from '../design';
import type { CardText } from './labels';

export function ShowCard({ title, text }: { title: string; text: CardText }) {
    const line = (s: string) => (s ? <p className="lw-app-card__line">{s}</p> : null);
    return (
        <Card title={title}>
            {line(text.meta)}
            {line(text.trope)}
            {line(text.serviceStar)}
            <ScoreMeter score={text.score} />
            {line(text.warning)}
        </Card>
    );
}
