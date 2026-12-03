import { currentWipeGeneration, isWiped, readDb, StoreWipedError, writeTx, type IdentityRecord } from './db';
import { toBase64Url } from './base64url';

export type Identity = Omit<IdentityRecord, 'id'>;

export class KeyUnsupportedError extends Error {
    constructor() {
        super('This browser cannot make Ed25519 keys.');
        this.name = 'KeyUnsupportedError';
    }
}

const KEY = 'primary';

function generate(): Promise<CryptoKeyPair> {
    return crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as Promise<CryptoKeyPair>;
}

let support: Promise<'ok' | 'unsupported'> | null = null;

/** Tries to make a throwaway key once per page and remembers the answer. */
export function keySupport(): Promise<'ok' | 'unsupported'> {
    support ??= (async () => {
        try {
            await generate();
            return 'ok' as const;
        } catch {
            // Includes a missing crypto.subtle, which throws before any promise exists.
            return 'unsupported' as const;
        }
    })();
    return support;
}

/** Test helper: forget the cached probe and any in-flight creation. Not part of the public API. */
export function __resetKeySupportForTests(): void {
    support = null;
    creating = null;
}

function toIdentity({ id: _id, ...identity }: IdentityRecord): Identity {
    return identity;
}

/** The stored key, or null. Never creates one. */
export async function getIdentity(): Promise<Identity | null> {
    const record = await readDb(() => undefined, (db) => db.get('identity', KEY));
    return record ? toIdentity(record) : null;
}

let creating: Promise<Identity> | null = null;
// The wipe count when `creating` started: a creation from before a wipe is not shared after it.
let creatingSince = 0;

async function create(since: number): Promise<Identity> {
    const existing = await getIdentity();
    if (existing) return existing;

    if ((await keySupport()) === 'unsupported') throw new KeyUnsupportedError();

    // Generate outside any transaction: awaiting crypto inside one lets IndexedDB auto-commit.
    const pair = await generate();
    const record: IdentityRecord = {
        id: KEY,
        alg: 'Ed25519',
        privateKey: pair.privateKey,
        publicKey: pair.publicKey,
        publicKeyRaw: toBase64Url(await crypto.subtle.exportKey('raw', pair.publicKey)),
        createdAt: Date.now(),
    };

    // Another tab may have stored a key meanwhile: keep that one.
    return writeTx(['identity'], async (tx) => {
        const winner = await tx.store.get(KEY);
        if (winner) return toIdentity(winner);
        await tx.store.put(record, KEY);
        return toIdentity(record);
    }, since);
}

/**
 * Called only when a person saves their first rating. Makes the key once, never twice.
 * Rejects with StoreWipedError rather than resolve with a key a wipe destroyed:
 * one this tab started after the call, or another tab's wipe that reached this one.
 */
export function getOrCreateIdentity(): Promise<Identity> {
    const since = currentWipeGeneration();
    if (isWiped()) return Promise.reject(new StoreWipedError());
    if (!creating || creatingSince !== since) {
        const attempt: Promise<Identity> = create(since).finally(() => {
            if (creating === attempt) creating = null;
        });
        creating = attempt;
        creatingSince = since;
    }
    // Checked per caller, on settling: the shared attempt stays usable for calls made after it.
    return creating.then((identity) => {
        if (isWiped() || currentWipeGeneration() !== since) throw new StoreWipedError();
        return identity;
    });
}
