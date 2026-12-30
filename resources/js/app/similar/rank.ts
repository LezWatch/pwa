// Which shows are like which, worked out on this device from the cached catalogue. Seeds may be
// the person's liked set, so nothing here is ever sent anywhere.
import { byName } from '../results/filter';
import type { Catalogue, Show, Term, TropeCategory } from '../types';

export interface SimilarHit {
    show: Show;
    /** A seed lists this show in `similar`, or this show lists a seed: LezWatch.TV's editors picked it. */
    picked: boolean;
    /** The tag score summed over the seeds. Higher is closer. */
    score: number;
    /** Up to two shared genre or trope names, for the row's "why". */
    shared: string[];
    /** The seed that contributed most, a picked seed first: Tonight's "because you liked …". */
    because: number;
}

/**
 * What each shared part adds against one seed. Genres weigh most, then tropes; era counts more
 * than network (agreed 2026-12-23); format and country only break ties.
 *
 * Tropes weigh by their category on LezWatch.TV's show score (Mika, 2026-12-30), so an editor who
 * moves a trope changes the ranking at the next sync. A shared good trope (Happy Ending, Everyone's
 * Queer) says most about the feel someone loved. Bad and ploy tropes (Bury Your Queers,
 * Queerbaiting, Queer of the Week…) count for less and are never enough alone: two shows doing
 * the same harm says little about whether someone will enjoy the second.
 */
export const WEIGHTS = {
    genre: 3,
    goodTrope: 2.5,
    trope: 2,
    weakTrope: 0.5,
    era: 1.5,
    network: 1,
    format: 0.5,
    country: 0.5,
} as const;

/** "None!": the trope a show with no tropes carries. Sharing it says nothing, so it never counts. */
export const NO_TROPES = 'none';

/** How a trope counts. `ignored` is NO_TROPES. */
export type TropeKind = 'good' | 'trope' | 'weak' | 'ignored';

const KIND_OF: Record<TropeCategory, TropeKind> = { good: 'good', maybe: 'trope', na: 'trope', bad: 'weak', ploy: 'weak' };
const KIND_WEIGHT: Record<TropeKind, number> = { good: WEIGHTS.goodTrope, trope: WEIGHTS.trope, weak: WEIGHTS.weakTrope, ignored: 0 };
/** The "why" line's order among terms shared as often: genres, good tropes, other tropes; weak ones only last. */
const KIND_RANK: Record<TropeKind, number> = { good: 1, trope: 2, weak: 3, ignored: 4 };
const GENRE_RANK = 0;
const WEAK_RANK = KIND_RANK.weak;

/** Years apart at which era stops adding anything. */
const ERA_FADE = 10;
const MAX_SHARED = 2;

export interface PreparedSimilar {
    catalogue: Catalogue;
    byId: ReadonlyMap<number, Show>;
    /** Both directions of `similar`: each show to the shows it lists or that list it. */
    picks: ReadonlyMap<number, ReadonlySet<number>>;
    /** Each known trope id's kind, from its category. */
    kinds: ReadonlyMap<number, TropeKind>;
}

const prepared = new WeakMap<Catalogue, PreparedSimilar>();

/** Done once per loaded catalogue: a reloaded one is a new object and is prepared again. */
export function prepareSimilar(c: Catalogue): PreparedSimilar {
    const hit = prepared.get(c);
    if (hit) return hit;
    const byId = new Map(c.shows.map((s) => [s.id, s]));
    const picks = new Map<number, Set<number>>();
    const link = (from: number, to: number) => {
        let set = picks.get(from);
        if (!set) picks.set(from, (set = new Set()));
        set.add(to);
    };
    for (const s of c.shows) {
        for (const other of s.similar) {
            // An old cached catalogue may still list the show itself or a show that's gone.
            if (other === s.id || !byId.has(other)) continue;
            link(s.id, other);
            link(other, s.id);
        }
    }
    const kinds = new Map<number, TropeKind>(
        Object.entries(c.terms.tropes).map(([id, t]) => [Number(id), t.slug === NO_TROPES ? 'ignored' : (KIND_OF[t.category] ?? 'trope')]),
    );
    const p = { catalogue: c, byId, picks, kinds };
    prepared.set(c, p);
    return p;
}

function known(ids: number[], dictionary: Record<string, Term>): number[] {
    return ids.filter((id) => String(id) in dictionary);
}

function countShared(a: number[], b: number[]): number {
    const set = new Set(a);
    return b.filter((id) => set.has(id)).length;
}

/** First and last year on air, with an on-air show running to `year`. null with no start year. */
function span(s: Show, year: number): [number, number] | null {
    if (s.year_start === null) return null;
    return [s.year_start, s.year_end ?? (s.on_air ? year : s.year_start)];
}

/** WEIGHTS.era when the runs overlap, falling to 0 at ERA_FADE years apart. */
function eraScore(a: Show, b: Show, year: number): number {
    const x = span(a, year);
    const y = span(b, year);
    if (!x || !y) return 0;
    const gap = Math.max(0, y[0] - x[1], x[0] - y[1]);
    return gap >= ERA_FADE ? 0 : WEIGHTS.era * (1 - gap / ERA_FADE);
}

/**
 * Ranks every show that isn't a seed against the seeds. A show is a hit when it's picked, or shares
 * a genre or a good, maybe or uncategorised trope with some seed: era, network, format, country,
 * bad and ploy tropes alone never make it "like this", and "None!" never counts.
 * `eligible` is the caller's rule for candidates (filters, watched, Not for me); seeds always seed.
 */
export function rankSimilar(
    p: PreparedSimilar,
    seeds: Iterable<number>,
    { eligible = () => true, year = new Date().getFullYear() }: { eligible?: (show: Show) => boolean; year?: number } = {},
): SimilarHit[] {
    const { terms } = p.catalogue;
    const seedShows = [...new Set(seeds)].map((id) => p.byId.get(id)).filter((s): s is Show => s !== undefined);
    if (seedShows.length === 0) return [];
    const seedIds = new Set(seedShows.map((s) => s.id));

    const hits: SimilarHit[] = [];
    for (const show of p.catalogue.shows) {
        if (seedIds.has(show.id) || !eligible(show)) continue;
        const genres = known(show.genres, terms.genres);
        const tropes = known(show.tropes, terms.tropes).filter((id) => p.kinds.get(id) !== 'ignored');
        const showPicks = p.picks.get(show.id);

        let picked = false;
        let score = 0;
        let best: { picked: boolean; score: number; id: number } | null = null;
        // Term name to how many seeds share it, and its rank for the order (GENRE_RANK or KIND_RANK).
        const sharedCount = new Map<string, { n: number; rank: number }>();

        for (const seed of seedShows) {
            const seedPicked = showPicks?.has(seed.id) ?? false;
            const seedGenres = known(seed.genres, terms.genres);
            const seedTropes = known(seed.tropes, terms.tropes);
            const g = countShared(seedGenres, genres);
            const seedTropeSet = new Set(seedTropes);
            const sharedTropes = tropes.filter((id) => seedTropeSet.has(id));
            const strong = sharedTropes.filter((id) => p.kinds.get(id) !== 'weak').length;
            let s = 0;
            if (g + strong > 0) {
                s =
                    g * WEIGHTS.genre +
                    sharedTropes.reduce((sum, id) => sum + KIND_WEIGHT[p.kinds.get(id) ?? 'trope'], 0) +
                    eraScore(seed, show, year) +
                    countShared(seed.stations, show.stations) * WEIGHTS.network +
                    countShared(seed.formats, show.formats) * WEIGHTS.format +
                    countShared(seed.countries, show.countries) * WEIGHTS.country;
                // Weak tropes are named only when nothing else fills the line.
                const note = (name: string, rank: number) =>
                    sharedCount.set(name, { n: (sharedCount.get(name)?.n ?? 0) + 1, rank });
                const genreSet = new Set(genres);
                for (const id of seedGenres) if (genreSet.has(id)) note(terms.genres[String(id)].name, GENRE_RANK);
                for (const id of sharedTropes) note(terms.tropes[String(id)].name, KIND_RANK[p.kinds.get(id) ?? 'trope']);
            }
            if (!seedPicked && s === 0) continue;
            picked ||= seedPicked;
            score += s;
            const better =
                !best ||
                (seedPicked && !best.picked) ||
                (seedPicked === best.picked && (s > best.score || (s === best.score && seed.id < best.id)));
            if (better) best = { picked: seedPicked, score: s, id: seed.id };
        }
        if (!best) continue;

        const shared = [...sharedCount.entries()]
            .sort(
                ([an, a], [bn, b]) =>
                    Number(a.rank === WEAK_RANK) - Number(b.rank === WEAK_RANK) || b.n - a.n || a.rank - b.rank || byName.compare(an, bn),
            )
            .slice(0, MAX_SHARED)
            .map(([name]) => name);
        hits.push({ show, picked, score, shared, because: best.id });
    }

    return hits.sort(
        (x, y) =>
            Number(y.picked) - Number(x.picked) ||
            y.score - x.score ||
            (y.show.lwtv_score ?? -Infinity) - (x.show.lwtv_score ?? -Infinity) ||
            byName.compare(x.show.title, y.show.title) ||
            x.show.id - y.show.id,
    );
}
