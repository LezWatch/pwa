// Builders for the search tests. Not imported by app code.
import type { Catalogue, Show, Term } from '../types';

let nextId = 1;

export function show(title: string, overrides: Partial<Show> = {}): Show {
    const id = overrides.id ?? nextId++;
    return {
        id,
        slug: `show-${id}`,
        title,
        url: '',
        added: null,
        year_start: null,
        year_end: null,
        seasons: null,
        on_air: false,
        formats: [],
        countries: [],
        stations: [],
        genres: [],
        tropes: [],
        queer_death: false,
        trigger: null,
        star: null,
        we_love: false,
        lwtv_score: null,
        viewer_score: null,
        viewer_votes: null,
        tmdb_id: null,
        similar: [],
        ...overrides,
    };
}

const dict = (names: Record<number, string>): Record<string, Term> =>
    Object.fromEntries(Object.entries(names).map(([id, name]) => [id, { slug: `t${id}`, name }]));

export function catalogue(
    shows: Show[],
    terms: { tropes?: Record<number, string>; genres?: Record<number, string>; stations?: Record<number, string> } = {},
): Catalogue {
    return {
        schema_version: 1,
        generated_at: '',
        data_version: '',
        terms: {
            tropes: Object.fromEntries(
                Object.entries(dict(terms.tropes ?? {})).map(([id, term]) => [id, { ...term, category: 'na' as const }]),
            ),
            genres: dict(terms.genres ?? {}),
            formats: {},
            countries: {},
            stations: dict(terms.stations ?? {}),
        },
        shows,
        airing: [],
    };
}
