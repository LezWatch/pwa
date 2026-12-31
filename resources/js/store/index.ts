// The only module screens import from.
export {
    getSettings,
    saveSettings,
    resetFilters,
    defaultSettings,
    validateSettings,
    SettingsError,
    SORT_ORDERS,
    type Settings,
    type SortOrder,
} from './settings';
export { StoreWipedError, onReplaced } from './db';
export {
    isWatched,
    setWatched,
    listWatched,
    getRating,
    setRating,
    listRatings,
    isLiked,
    listLiked,
    listLikedRecords,
    setLiked,
    isHidden,
    listHidden,
    setHidden,
    ShowError,
    type RatingValue,
    type Rating,
} from './shows';
export {
    isOnWatchList,
    listWatchList,
    listWatchListRecords,
    setOnWatchList,
    type WatchListEntry,
} from './watchlist';
export {
    keySupport,
    getIdentity,
    getOrCreateIdentity,
    KeyUnsupportedError,
    type Identity,
} from './identity';
export { storageStatus, requestPersistence, isInstalled, type StorageStatus } from './status';
export { exportBackup } from './backup';
export { BackupError, type BackupPlaintext } from './backup-format';
export { importBackup } from './import';
export { wipeEverything, onWiped, isDeletePending, whenWipeFinishes } from './wipe';
export { enroll, sendRating, withdrawRating, deleteServerRatings, RatingsApiError } from './ratings';
export type { SendOptions } from './ratings';
export {
    getUsageCounts,
    setUsageCounts,
    noteFeature,
    noteError,
    flushUsage,
    FEATURES,
    ERROR_KINDS,
    type Feature,
    type ErrorKind,
} from './usage';
