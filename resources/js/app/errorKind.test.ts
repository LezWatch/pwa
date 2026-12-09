import { expect, test } from 'vitest';
import { BackupError, KeyUnsupportedError, RatingsApiError, SettingsError, ShowError, StoreWipedError } from '../store';
import { CatalogueError, OfflineError } from './data';
import { errorKind } from './errorKind';

test('catalogue: loading or reading /api/shows or /api/availability', () => {
    expect(errorKind(new CatalogueError('Could not load /api/shows (status 503).'))).toBe('catalogue');
    expect(errorKind(new OfflineError())).toBe('catalogue');
});

test('rating: enrolling or sending a vote, and the key it signs with', () => {
    expect(errorKind(new RatingsApiError('/api/ratings answered 500.', null, 500, true))).toBe('rating');
    expect(errorKind(new KeyUnsupportedError())).toBe('rating');
    expect(errorKind(new DOMException('no Ed25519', 'NotSupportedError'))).toBe('rating');
    expect(errorKind(new DOMException('sign failed', 'OperationError'))).toBe('rating');
});

test('store: IndexedDB and what the store refuses', () => {
    expect(errorKind(new DOMException('full', 'QuotaExceededError'))).toBe('store');
    expect(errorKind(new DOMException('closing', 'InvalidStateError'))).toBe('store');
    expect(errorKind(new DOMException('aborted', 'AbortError'))).toBe('store');
    expect(errorKind(new SettingsError('Invalid setting: region'))).toBe('store');
    expect(errorKind(new ShowError('not watched'))).toBe('store');
});

test('other: anything else, thrown values included', () => {
    expect(errorKind(new TypeError('x is undefined'))).toBe('other');
    expect(errorKind(new Error('boom'))).toBe('other');
    expect(errorKind(new BackupError('invalid-contents'))).toBe('other');
    expect(errorKind(new StoreWipedError())).toBe('other');
    expect(errorKind('a string')).toBe('other');
    expect(errorKind(null)).toBe('other');
});
