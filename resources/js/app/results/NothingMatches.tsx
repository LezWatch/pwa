import { SearchIcon } from './icons';
import type { Empty, Suggestion } from './suggest';

export function NothingMatches({
    empty,
    regionName,
    onSuggestion,
    onReset,
}: {
    empty: Empty;
    regionName: string;
    onSuggestion(s: Suggestion): void;
    onReset(): void;
}) {
    return (
        <section className="lw-app-nothing">
            <span className="lw-app-nothing__icon" aria-hidden="true">
                <SearchIcon />
            </span>
            <h2>No shows match yet</h2>
            {empty.reason === 'tropes' && (
                <p>
                    A show needs <strong>at least one</strong> of your included tropes, and every other filter has to fit too. Loosen one and your list will grow.
                </p>
            )}
            {empty.reason === 'filters' && <p>No show on your services fits every filter you've set. Loosen one and your list will grow.</p>}
            {empty.reason === 'queer-death' && (
                <p>
                    Every show that fits your other filters has a queer character who dies. Turn off "Hide shows where a queer character
                    dies" above to see them.
                </p>
            )}
            {empty.reason === 'no-shows-on-services' && (
                <p>We don't know of any shows on your services in {regionName} yet. Try adding another service.</p>
            )}
            {empty.suggestions.map((s) => (
                <button key={s.label} type="button" className="lw-app-suggest" onClick={() => onSuggestion(s)}>
                    {s.label}
                </button>
            ))}
            <button type="button" className="lw-app-linkbtn" onClick={onReset}>
                Reset all filters
            </button>
        </section>
    );
}
