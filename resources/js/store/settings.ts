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
    /** List order only: on-air shows first. Hides nothing, so it is not a filter. */
    onAirFirst: boolean;
}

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
        onAirFirst: true,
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
        // Added in 0.3.0. Records and backups from before it have no key and come back on.
        onAirFirst: v.onAirFirst === undefined ? true : bool(v.onAirFirst, 'onAirFirst'),
    };
}

/** The stored record over the defaults, validated. Internal: the backup reads it too. */
export function withDefaults(stored: Partial<Settings> | undefined): Settings {
    return validateSettings({ ...defaultSettings(), ...stored });
}

export async function getSettings(): Promise<Settings> {
    return withDefaults(await readDb(() => undefined, (db) => db.get('settings', KEY)));
}

/**
 * Read, merge, validate and write in one readwrite transaction, so concurrent
 * saves can't lose each other's changes. A failed validation puts nothing.
 */
async function update(patch: (current: Settings) => Partial<Settings>): Promise<Settings> {
    return writeTx(['settings'], async (tx) => {
        const current = withDefaults(await tx.store.get(KEY));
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
