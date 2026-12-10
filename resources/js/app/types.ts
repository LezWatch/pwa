// Shapes of the two v1 catalogue routes: docs/api/app-catalogue-v1.md.
// Unknown fields are ignored, so only what the app reads is typed.

export interface Term {
    slug: string;
    name: string;
}

export type Trigger = 'low' | 'med' | 'high';
export type Star = 'gold' | 'silver' | 'bronze' | 'anti';

export interface Show {
    id: number;
    slug: string;
    title: string;
    url: string;
    /**
     * When the show reached LezWatch.TV, ISO 8601 UTC, or null when unknown. WordPress doesn't
     * send it yet (lwtv-underscores#828): see `loadCatalogue`.
     */
    added: string | null;
    year_start: number | null;
    year_end: number | null;
    /** A positive count, or null when unknown. Missing from older catalogues: see `loadCatalogue`. */
    seasons: number | null;
    on_air: boolean;
    formats: number[];
    countries: number[];
    stations: number[];
    genres: number[];
    tropes: number[];
    queer_death: boolean;
    trigger: Trigger | null;
    star: Star | null;
    /** A Show We Love. Missing from older catalogues: see `loadCatalogue`. */
    we_love: boolean;
    lwtv_score: number | null;
    viewer_score: number | null;
    viewer_votes: number | null;
    tmdb_id: number | null;
    similar: number[];
}

export interface Catalogue {
    schema_version: number;
    generated_at: string;
    data_version: string;
    terms: {
        tropes: Record<string, Term>;
        genres: Record<string, Term>;
        formats: Record<string, Term>;
        countries: Record<string, Term>;
        stations: Record<string, Term>;
    };
    shows: Show[];
}

export type OfferType = 'flatrate' | 'free' | 'ads' | 'rent' | 'buy';

export interface Availability {
    schema_version: number;
    generated_at: string;
    data_version: string;
    attribution: { text: string; url: string };
    services: Record<string, { name: string }>;
    providers: Record<string, { name: string; service: string | null; logo: string | null }>;
    regions: Record<string, { name: string; services: string[] }>;
    shows: Record<string, Record<string, Partial<Record<OfferType, number[]>>>>;
}
