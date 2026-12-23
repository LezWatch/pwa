import type { Settings, SortOrder } from '../../store';
import type { Availability, Catalogue, Star, Term } from '../types';
import { byName, orderServices, type Result } from './filter';

export interface Chip {
    key: string;
    icon: '✓' | '✕' | null;
    text: string;
    /** Accessible name. */
    name: string;
    /** Accessible name of the remove button. */
    removeName: string;
    /** The settings change that takes this filter off. */
    remove: Partial<Settings>;
}

export interface CardText {
    meta: string;
    /** One trope: the first the person included, else the first by name. Empty when there is none. */
    trope: string;
    onAir: boolean;
    /** A queer character dies. */
    death: boolean;
    /** A Show We Love, shown as a heart by the title. */
    weLove: boolean;
    /** The first service and how many more, like "Netflix +1". */
    service: string;
    /** The star tier, shown as an icon. `starLabel` is its accessible name, empty with no star. */
    star: Star | null;
    starLabel: string;
    /** The service and star in words, like "Netflix · Gold star". The show screen reads this one. */
    serviceStar: string;
    score: number | null;
    /** "Low warning" and so on, or "No warning listed". */
    warning: string;
    /** False when the show has no warning: the list card then says nothing, the show screen still does. */
    hasWarning: boolean;
}

/** The heart's accessible name, on the card and the show screen. */
export const WE_LOVE_LABEL = 'A show we love';

const num = (n: number) => n.toLocaleString('en-US');

export function headerLine(a: Availability, s: Settings): string {
    if (s.region === null || !(s.region in a.regions)) return 'No country chosen';
    const region = a.regions[s.region].name;
    if (s.services === 'all') return `${region} · All services`;
    const names = orderServices(s.services, a, s.region).map((slug) => a.services[slug]?.name ?? slug);
    const more = names.length > 3 ? ` +${num(names.length - 3)} more` : '';
    return `${region} · ${names.slice(0, 3).join(', ')}${more}`;
}

const TRIGGER_CHIP: Partial<Record<Settings['triggers'], string>> = {
    'hide-high': 'Hiding High',
    'hide-med-high': 'Hiding Medium and High',
    'hide-any': 'Hiding any warning',
};

const TIER_ORDER: Settings['starTiers'] = ['gold', 'silver', 'bronze'];
const TIER_NAME = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' } as const;

type TermKind = 'tropes' | 'genres';

/** Terms of one list saved as `choice` that the catalogue still has, by name. */
function picked(c: Catalogue, s: Settings, kind: TermKind, choice: 'include' | 'exclude') {
    return Object.entries(s[kind])
        .filter(([id, v]) => v === choice && id in c.terms[kind])
        .map(([id]) => ({ id, name: c.terms[kind][id].name }))
        .sort((x, y) => byName.compare(x.name, y.name));
}

export interface FilterSummary {
    /** Shows need at least one of these genres. */
    genres: string[];
    /** Shows need at least one of these tropes. */
    include: string[];
}

/**
 * What a show needs to have. What the list leaves out is on the chips (excluded terms, the
 * trigger level) and the Hiding line (the three hide switches), so it isn't repeated here.
 */
export function filterSummary(c: Catalogue, s: Settings): FilterSummary {
    const names = (kind: TermKind) => picked(c, s, kind, 'include').map((t) => t.name);
    return { genres: names('genres'), include: names('tropes') };
}

/** The three hide switches, in the order the Hiding line and the sheet show them. */
export const HIDE_SWITCHES: ReadonlyArray<{
    key: 'hideWatched' | 'hideLowRated' | 'hideQueerDeath';
    label: string;
    description?: string;
    /** How the Hiding line names it, lowercase. */
    hiding: string;
}> = [
    { key: 'hideWatched', label: "Hide shows I've watched", hiding: "shows I've watched" },
    {
        key: 'hideLowRated',
        label: 'Hide shows I rated Meh or lower',
        description: 'Hate, Dislike or Meh',
        hiding: 'shows I rated Meh or lower',
    },
    { key: 'hideQueerDeath', label: 'Hide shows where a queer character dies', hiding: 'queer character deaths' },
];

/** The Hiding panel's link to the Not for me screen. */
export const NOT_FOR_ME_LINK = 'See shows marked Not for me';

/**
 * After "Hiding:": "Nothing", or what the switches and Not for me hide, like
 * "Shows I've watched, 1 show you marked Not for me". `hidden` is hiddenCount's answer.
 */
export function hidingText(s: Settings, hidden = 0): string {
    const on = HIDE_SWITCHES.filter((h) => s[h.key]).map((h) => h.hiding);
    if (hidden > 0) on.push(`${countLabel(hidden)} you marked Not for me`);
    if (on.length === 0) return 'Nothing';
    const text = on.join(', ');
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The "Only shows I've rated" switch (#192): its name, and what the list and sheet say about it. */
export const RATED_ONLY_LABEL = "Only shows I've rated";
export const RATED_ONLY_HELP = "Every show you've rated, newest rating first. Your other filters wait until you turn this off.";
export const RATED_ONLY_NOTE = "Showing every show you've rated, newest rating first. Your other filters are paused.";
export const RATED_ONLY_SORT_HELP = `Newest rating first while "${RATED_ONLY_LABEL}" is on.`;

export function chips(c: Catalogue, s: Settings): Chip[] {
    // The other filters are paused, so their chips would claim filtering that isn't happening.
    if (s.ratedOnly) {
        return [
            {
                key: 'rated-only',
                icon: null,
                text: RATED_ONLY_LABEL,
                name: `${RATED_ONLY_LABEL}, open filters`,
                removeName: `Remove ${RATED_ONLY_LABEL}`,
                remove: { ratedOnly: false },
            },
        ];
    }
    const out: Chip[] = [];

    // Genres first, then tropes; within each, included then excluded, by name.
    for (const kind of ['genres', 'tropes'] as const) {
        const prefix = kind === 'genres' ? 'genre' : 'trope';
        const without = (id: string) => {
            const rest = { ...s[kind] };
            delete rest[Number(id)];
            return kind === 'genres' ? { genres: rest } : { tropes: rest };
        };
        for (const [choice, icon, word] of [['include', '✓', 'included'], ['exclude', '✕', 'excluded']] as const) {
            for (const t of picked(c, s, kind, choice)) {
                out.push({
                    key: `${prefix}-${t.id}`, icon, text: t.name, name: `${t.name}, ${word}, open filters`,
                    removeName: `Remove ${t.name}`, remove: without(t.id),
                });
            }
        }
    }

    const plain = (key: string, text: string, remove: Partial<Settings>) =>
        out.push({ key, icon: null, text, name: `${text}, open filters`, removeName: `Remove ${text}`, remove });
    const trigger = TRIGGER_CHIP[s.triggers];
    if (trigger) plain('triggers', trigger, { triggers: 'show-all' });
    if (s.starsOnly) {
        const picked = TIER_ORDER.filter((t) => s.starTiers.includes(t));
        const off = { starsOnly: false };
        if (picked.length === 3) plain('stars', 'Starred only', off);
        else if (picked.length === 0) plain('stars', 'No star picked', off);
        else plain('stars', `${picked.map((t) => TIER_NAME[t]).join(' and ')} only`, off);
    }
    if (s.showAnti) plain('anti', 'Showing Black stars', { showAnti: false });
    return out;
}

const STAR_TEXT = { gold: 'Gold star', silver: 'Silver star', bronze: 'Bronze star', anti: 'Black star' } as const;
const WARNING_TEXT = { low: 'Low warning', med: 'Medium warning', high: 'High warning' } as const;

/** The trope a card shows: one the person included if the show has it, else the first by name. */
function cardTrope(show: Result['show'], c: Catalogue, s: Settings): string {
    const known = show.tropes
        .filter((id) => String(id) in c.terms.tropes)
        .map((id) => ({ id, name: c.terms.tropes[String(id)].name }))
        .sort((x, y) => byName.compare(x.name, y.name));
    const included = known.find((t) => s.tropes[t.id] === 'include');
    return (included ?? known[0])?.name ?? '';
}

export function cardText(r: Result, c: Catalogue, a: Availability, s: Settings): CardText {
    const { show, services } = r;
    const format = show.formats.length > 0 ? c.terms.formats[show.formats[0]]?.name : undefined;
    const seasons = show.seasons === null ? null : `${num(show.seasons)} ${show.seasons === 1 ? 'season' : 'seasons'}`;
    const meta = [show.year_start === null ? null : String(show.year_start), seasons, format ?? null]
        .filter((p): p is string => p !== null)
        .join(' · ');

    const first = services[0] ? (a.services[services[0]]?.name ?? services[0]) : '';
    const more = services.length > 1 ? ` +${num(services.length - 1)}` : '';
    const star = show.star ? STAR_TEXT[show.star] : 'No star';

    return {
        meta,
        trope: cardTrope(show, c, s),
        onAir: show.on_air,
        death: show.queer_death,
        weLove: show.we_love,
        service: `${first}${more}`,
        star: show.star,
        starLabel: show.star ? STAR_TEXT[show.star] : '',
        serviceStar: first ? `${first}${more} · ${star}` : star,
        score: show.lwtv_score,
        warning: show.trigger ? WARNING_TEXT[show.trigger] : 'No warning listed',
        hasWarning: show.trigger !== null,
    };
}

export function countLabel(n: number): string {
    return `${num(n)} ${n === 1 ? 'show' : 'shows'}`;
}

/**
 * The line under the filter sheet's Genres or Tropes button: "Any", "2 included",
 * "2 included · 1 excluded" or "1 excluded". `spoken` is the same with a comma, for the
 * button's accessible name. Ids the dictionary no longer has don't count, as they don't filter.
 */
export function termSummary(
    choices: Record<number, 'include' | 'exclude'>,
    dictionary: Record<string, Term>,
): { text: string; spoken: string } {
    let included = 0;
    let excluded = 0;
    for (const [id, choice] of Object.entries(choices)) {
        if (!(id in dictionary)) continue;
        if (choice === 'include') included++;
        else excluded++;
    }
    const parts = [included ? `${num(included)} included` : '', excluded ? `${num(excluded)} excluded` : ''].filter(Boolean);
    if (parts.length === 0) return { text: 'Any', spoken: 'Any' };
    return { text: parts.join(' · '), spoken: parts.join(', ') };
}

export function applyLabel(n: number): string {
    return `Show ${num(n)} ${n === 1 ? 'Show' : 'Shows'}`;
}

export const TRIGGER_SEGMENTS: ReadonlyArray<{ value: Settings['triggers']; short: string; name: string }> = [
    { value: 'show-all', short: 'Show all', name: 'Show all warnings' },
    { value: 'hide-high', short: 'Hide High', name: 'Hide High warnings' },
    { value: 'hide-med-high', short: 'Hide Med+', name: 'Hide Medium and High warnings' },
    { value: 'hide-any', short: 'Hide any', name: 'Hide any warning' },
];

export const TRIGGER_HELP: Record<Settings['triggers'], string> = {
    'show-all': 'Showing every show, whatever its warning.',
    'hide-high': 'Hiding shows with High warnings. Unrated shows always appear.',
    'hide-med-high': 'Hiding shows with Medium or High warnings. Unrated shows always appear.',
    'hide-any': 'Hiding shows with any warning. Unrated shows always appear.',
};

/**
 * The sheet's List order choices, in the order they're listed. 'recent' is left out while the
 * catalogue has no added dates: see `sortChoices`.
 */
export const SORT_CHOICES: ReadonlyArray<{ value: SortOrder; label: string }> = [
    { value: 'best', label: 'Best match' },
    { value: 'on-air', label: 'Best match, on air first' },
    { value: 'newest', label: 'Newest show first' },
    { value: 'oldest', label: 'Oldest show first' },
    { value: 'recent', label: 'Recently added first' },
];

/** The choices to offer: every one, or all but "Recently added" when no show has a date yet. */
export function sortChoices(hasAdded: boolean): ReadonlyArray<{ value: SortOrder; label: string }> {
    return hasAdded ? SORT_CHOICES : SORT_CHOICES.filter((o) => o.value !== 'recent');
}

export const SORT_YEAR_HELP = 'Shows with no year come last.';

export const SORT_ADDED_HELP = 'Shows with no date added come last.';
