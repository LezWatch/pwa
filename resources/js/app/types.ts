// Shapes of the two v1 catalogue routes: docs/api/app-catalogue-v1.md.
// Unknown fields are ignored, so only what the app reads is typed.

export interface Term {
    slug: string;
    name: string;
}

/** How LezWatch.TV's show score counts a trope. `na` is neither way. */
export type TropeCategory = 'good' | 'maybe' | 'bad' | 'ploy' | 'na';

export interface TropeTerm extends Term {
    /** Missing from catalogues cached before 1.2.0: see `withShowDefaults`. */
    category: TropeCategory;
}

/** One episode airing today through the next 7 days, in LezWatch.TV's site time. */
export interface AiringEntry {
    show_id: number;
    /** ISO 8601 UTC. For an all-day entry, 00:00 on `air_date` in the show's timezone. */
    airs_at: string;
    /** YYYY-MM-DD, the day TVmaze gives. All-day entries are placed by this. */
    air_date: string;
    season: number | null;
    episode: number | null;
    episode_title: string | null;
    /** True when TVmaze has no time, or the show is a streaming drop. */
    all_day: boolean;
    /**
     * Why it's all-day: 'streaming' for a web channel release, 'no_time' for a broadcast with no time,
     * null when timed. Missing from catalogues built before LezWatch.TV 8.4.1; read with allDayReason,
     * which takes a missing or unknown value as unknown.
     */
    all_day_reason?: AllDayReason | null;
}

export type AllDayReason = 'streaming' | 'no_time';

export type Trigger = 'low' | 'med' | 'high';
export type Star = 'gold' | 'silver' | 'bronze' | 'anti';

export interface Show {
    id: number;
    slug: string;
    title: string;
    url: string;
    /**
     * When the show reached LezWatch.TV, ISO 8601 UTC, or null when unknown. Missing from
     * catalogues cached before 0.6.0: see `loadCatalogue`.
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
        tropes: Record<string, TropeTerm>;
        genres: Record<string, Term>;
        formats: Record<string, Term>;
        countries: Record<string, Term>;
        stations: Record<string, Term>;
    };
    shows: Show[];
    /** Sorted by `airs_at`. Missing from catalogues cached before 1.2.0: see `withShowDefaults`. */
    airing: AiringEntry[];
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
