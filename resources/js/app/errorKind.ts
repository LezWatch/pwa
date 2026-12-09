import { RatingsApiError, SettingsError, ShowError, KeyUnsupportedError, type ErrorKind } from '../store';
import { CatalogueError, OfflineError } from './data';

/** DOMExceptions Web Crypto throws, when making or using the rating key. The rest come from IndexedDB. */
const CRYPTO_ERRORS = new Set(['OperationError', 'NotSupportedError']);

/**
 * Sorts an error that reached report() into one of the fixed kinds the usage counts send
 * (#171). Only the kind ever leaves the phone, never the error's message or stack.
 */
export function errorKind(error: unknown): ErrorKind {
    if (error instanceof CatalogueError || error instanceof OfflineError) return 'catalogue';
    if (error instanceof RatingsApiError || error instanceof KeyUnsupportedError) return 'rating';
    if (error instanceof SettingsError || error instanceof ShowError) return 'store';
    if (error instanceof DOMException) return CRYPTO_ERRORS.has(error.name) ? 'rating' : 'store';
    return 'other';
}
