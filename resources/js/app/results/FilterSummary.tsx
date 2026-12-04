import type { FilterSummary as Summary } from './labels';

/** What the list is filtered by, in words: the A5 summary. Nothing to say renders nothing. */
export function FilterSummary({ summary }: { summary: Summary }) {
    if (summary.include.length === 0 && summary.hiding.length === 0) return null;
    return (
        <section aria-label="Filter summary" className="lw-app-summary">
            {summary.include.length > 0 ? (
                <p className="lw-app-summary__line">
                    <strong>Has at least one of:</strong> {summary.include.join(', ')}
                </p>
            ) : null}
            {summary.hiding.length > 0 ? (
                <p className="lw-app-summary__line">
                    <strong>Hiding:</strong> {summary.hiding.join(', ')}
                </p>
            ) : null}
        </section>
    );
}
