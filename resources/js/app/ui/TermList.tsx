import { useState } from 'react';
import { Field } from '../design';
import { matchesSearch, picksFirst } from '../setup/logic';
import type { Term } from '../types';
import { TriState, type TriValue } from './TriState';

export type TermChoices = Record<number, 'include' | 'exclude'>;

export interface TermListProps {
    /** The catalogue's dictionary for this kind of term, e.g. `terms.genres`. */
    dictionary: Record<string, Term>;
    /** The current choices. Ids missing from `dictionary` are ignored. */
    choices: TermChoices;
    /** Plural, lower case: used in "Search genres" and "Show all genres". */
    noun: 'genres' | 'tropes';
    /** The whole new choices, with Any dropped. */
    onChange(next: TermChoices): void;
}

/** Rows shown before "Show all", unless searching. */
export const FIRST_ROWS = 8;

/**
 * A searchable list of terms, each with an Any / Include / Exclude control.
 * The order (picks first) is set when the list appears and doesn't move while
 * it's on screen, so a row never jumps away from the person choosing it.
 */
export function TermList({ dictionary, choices, noun, onChange }: TermListProps) {
    // Ordered once per mount, and again only if the dictionary's terms change
    // (compared by content, so a fresh but equal object doesn't re-sort the list).
    const seen = JSON.stringify(dictionary);
    const [order, setOrder] = useState(() => ({ seen, terms: picksFirst(dictionary, choices) }));
    if (order.seen !== seen) setOrder({ seen, terms: picksFirst(dictionary, choices) });

    const [query, setQuery] = useState('');
    const [showAll, setShowAll] = useState(false);

    const one = noun.slice(0, -1);
    const searching = query.trim() !== '';
    const matches = searching ? order.terms.filter((t) => matchesSearch(t.name, query)) : order.terms;
    const visible = searching || showAll ? matches : matches.slice(0, FIRST_ROWS);

    const choose = (id: number, value: TriValue) => {
        const next = { ...choices };
        if (value === 'any') delete next[id];
        else next[id] = value;
        onChange(next);
    };

    return (
        <>
            <Field
                id={`${one}-search`}
                label={`Search ${noun}`}
                kind="search"
                placeholder={`Search ${noun}`}
                value={query}
                onChange={(e) => setQuery(e.target.value as string)}
            />
            <div className="lw-app-rows">
                {visible.map((t) => (
                    <div className="lw-app-row" key={t.id}>
                        <span className="lw-app-row__name">{t.name}</span>
                        <TriState
                            name={`${one}-${t.id}`}
                            label={t.name}
                            value={choices[t.id] ?? 'any'}
                            onChange={(v) => choose(t.id, v)}
                        />
                    </div>
                ))}
            </div>
            {!searching && !showAll && matches.length > FIRST_ROWS ? (
                <button type="button" className="lw-app-linkbtn" onClick={() => setShowAll(true)}>
                    Show all {noun}
                </button>
            ) : null}
        </>
    );
}
