import { readDb, writeTx } from './db';

export interface Settings {
    schema: 1;
    setupComplete: boolean; // false until guided setup finishes
    region: string | null; // ISO 3166-1 alpha-2, e.g. "US"
    services: string[] | 'all'; // availability `services` slugs
    tropes: Record<number, 'include' | 'exclude'>; // term id -> choice; absent = Any
    genres: Record<number, 'include' | 'exclude'>; // same shape as tropes
    hideQueerDeath: boolean;
    triggers: 'show-all' | 'hide-high' | 'hide-med-high' | 'hide-any';
    starsOnly: boolean;
    starTiers: Array<'gold' | 'silver' | 'bronze'>;
    showAnti: boolean;
    /** Hide shows this device has marked watched. Checked on the device only. */
    hideWatched: boolean;
    /** Hide shows this device rated Hate, Dislike or Meh. Checked on the device only. */
    hideLowRated: boolean;
    /**
     * List every show this device has rated, newest rating first, and nothing else (#192). While
     * it's on, region, services and every other filter are set aside, not changed: turning it off
     * brings them back as they were. Checked on the device only.
     */
    ratedOnly: boolean;
    /** List order only. Hides nothing, so it is not a filter. */
    sort: SortOrder;
}

/**
 * 'best': LezWatch score, then title, then id. 'on-air': the same, with every on-air show first.
 * 'newest' and 'oldest': by first-season year, shows with no year last, ties by 'best'.
 * 'recent' (0.6.0): by the date the show reached LezWatch.TV, newest first, shows with no date
 * last, ties by 'best'. Saved as asked, but the list only uses it once the catalogue has dates:
 * see `listOrder` in app/results/filter.ts.
 */
export type SortOrder = 'best' | 'on-air' | 'newest' | 'oldest' | 'recent';
export const SORT_ORDERS: readonly SortOrder[] = ['best', 'on-air', 'newest', 'oldest', 'recent'];

export class SettingsError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SettingsError';
    }
}

const KEY = 'current';
const TRIGGERS = ['show-all', 'hide-high', 'hide-med-high', 'hide-any'] as const;
const TIERS = ['gold', 'silver', 'bronze'] as const;

export function defaultSettings(): Settings {
    return {
        schema: 1,
        setupComplete: false,
        region: null,
        services: 'all',
        tropes: {},
        genres: {},
        hideQueerDeath: true,
        triggers: 'show-all',
        starsOnly: false,
        starTiers: ['gold', 'silver', 'bronze'],
        showAnti: false,
        hideWatched: false,
        hideLowRated: false,
        ratedOnly: false,
        sort: 'on-air',
    };
}

function fail(field: string): never {
    throw new SettingsError(`Invalid setting: ${field}`);
}

function bool(v: unknown, field: string): boolean {
    return typeof v === 'boolean' ? v : fail(field);
}

/** A term id -> include/exclude map, as tropes and genres are saved. */
function termChoices(value: unknown, field: string): Record<number, 'include' | 'exclude'> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(field);
    const out: Record<number, 'include' | 'exclude'> = {};
    for (const [id, choice] of Object.entries(value as Record<string, unknown>)) {
        if (!/^[1-9]\d*$/.test(id) || (choice !== 'include' && choice !== 'exclude')) fail(field);
        out[Number(id)] = choice;
    }
    return out;
}

/** Checks every field and returns a fresh object. Unknown keys are dropped. */
export function validateSettings(value: unknown): Settings {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        fail('settings');
    }
    const v = value as Record<string, unknown>;

    if (v.schema !== 1) fail('schema');

    const region = v.region;
    if (region !== null && !(typeof region === 'string' && /^[A-Z]{2}$/.test(region))) fail('region');

    let services: Settings['services'];
    if (v.services === 'all') {
        services = 'all';
    } else if (
        Array.isArray(v.services) &&
        v.services.every((s) => typeof s === 'string' && s !== '')
    ) {
        services = [...(v.services as string[])];
    } else {
        fail('services');
    }

    const tropes = termChoices(v.tropes, 'tropes');
    // Added in 0.4.0. Records and backups from before it have no key and come back as Any.
    const genres = v.genres === undefined ? {} : termChoices(v.genres, 'genres');

    if (!(TRIGGERS as readonly unknown[]).includes(v.triggers)) fail('triggers');

    const tiers = v.starTiers;
    if (
        !Array.isArray(tiers) ||
        !tiers.every((t) => (TIERS as readonly unknown[]).includes(t)) ||
        new Set(tiers).size !== tiers.length
    ) {
        fail('starTiers');
    }

    // Added in 0.5.0, replacing 0.3.0's onAirFirst. Older records and backups load as their old
    // order: onAirFirst on (or missing, which meant on) is 'on-air', and off is 'best'.
    let sort: SortOrder;
    if (v.sort === undefined) {
        const onAirFirst = v.onAirFirst === undefined ? true : bool(v.onAirFirst, 'onAirFirst');
        sort = onAirFirst ? 'on-air' : 'best';
    } else if ((SORT_ORDERS as readonly unknown[]).includes(v.sort)) {
        sort = v.sort as SortOrder;
    } else {
        fail('sort');
    }

    return {
        schema: 1,
        setupComplete: bool(v.setupComplete, 'setupComplete'),
        region: region as string | null,
        services,
        tropes,
        genres,
        hideQueerDeath: bool(v.hideQueerDeath, 'hideQueerDeath'),
        triggers: v.triggers as Settings['triggers'],
        starsOnly: bool(v.starsOnly, 'starsOnly'),
        starTiers: [...(tiers as Settings['starTiers'])],
        showAnti: bool(v.showAnti, 'showAnti'),
        // Added in 0.5.0. Records and backups from before it have no key and hide nothing.
        hideWatched: v.hideWatched === undefined ? false : bool(v.hideWatched, 'hideWatched'),
        hideLowRated: v.hideLowRated === undefined ? false : bool(v.hideLowRated, 'hideLowRated'),
        // Added in 1.0.0. Records and backups from before it have no key and list as usual.
        ratedOnly: v.ratedOnly === undefined ? false : bool(v.ratedOnly, 'ratedOnly'),
        sort,
    };
}

/** The stored record over the defaults, validated. Internal: the backup reads it too. */
export function withDefaults(stored: Partial<Settings> | undefined): Settings {
    const merged: Record<string, unknown> = { ...defaultSettings(), ...stored };
    // A record from before 0.5.0 has onAirFirst and no sort: the default mustn't hide its order.
    if (stored && !('sort' in stored)) delete merged.sort;
    return validateSettings(merged);
}

export async function getSettings(): Promise<Settings> {
    return withDefaults(await readDb(() => undefined, async (db) => (await db.get('settings', KEY)) as Settings | undefined));
}

/**
 * Read, merge, validate and write in one readwrite transaction, so concurrent
 * saves can't lose each other's changes. A failed validation puts nothing.
 */
async function update(patch: (current: Settings) => Partial<Settings>): Promise<Settings> {
    return writeTx(['settings'], async (tx) => {
        const current = withDefaults((await tx.store.get(KEY)) as Settings | undefined);
        const next = validateSettings({ ...current, ...patch(current) });
        await tx.store.put(next, KEY);
        return next;
    });
}

export function saveSettings(patch: Partial<Settings>): Promise<Settings> {
    return update(() => patch);
}

/** Filters and list order back to defaults. Region, services and setupComplete are kept. */
export function resetFilters(): Promise<Settings> {
    return update((current) => ({
        ...defaultSettings(),
        region: current.region,
        services: current.services,
        setupComplete: current.setupComplete,
    }));
}
