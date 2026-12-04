import { test, expect } from 'vitest';
import vectors from '../../../tests/Fixtures/ratings/vectors.json';
import { fromBase64Url, toBase64Url } from './base64url';

// Checks whether signatures verify, never their bytes (WebKit bug 262499).

function importPublic(raw: string): Promise<CryptoKey> {
    return crypto.subtle.importKey('raw', fromBase64Url(raw), { name: 'Ed25519' }, true, ['verify']);
}

/** False for a bad signature, a malformed one Web Crypto rejects, or one that isn't base64url. */
async function verifies(publicKey: string, message: string, signature: string): Promise<boolean> {
    try {
        const key = await importPublic(publicKey);
        return await crypto.subtle.verify('Ed25519', key, fromBase64Url(signature), new TextEncoder().encode(message));
    } catch {
        return false;
    }
}

test.each(vectors.valid)('the $purpose vector verifies', async ({ message, signature }) => {
    expect(await verifies(vectors.publicKey, message, signature)).toBe(true);
});

test.each(vectors.invalid)('an invalid vector does not verify: $why', async ({ publicKey, message, signature }) => {
    expect(await verifies(publicKey, message, signature)).toBe(false);
});

test('a rating signed now with a fresh Web Crypto key verifies', async () => {
    const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    const publicKey = toBase64Url(await crypto.subtle.exportKey('raw', pair.publicKey));
    const message = `lwtv-rating:v1:90001:5:${Math.floor(Date.now() / 1000)}`;
    const signature = toBase64Url(await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode(message)));

    expect(publicKey).toHaveLength(43);
    expect(signature).toHaveLength(86);
    expect(await verifies(publicKey, message, signature)).toBe(true);
    expect(await verifies(publicKey, message.replace(':5:', ':4:'), signature)).toBe(false);
});
