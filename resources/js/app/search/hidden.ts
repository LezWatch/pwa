// Why the Shows list leaves a search result out. Follows `filterShows` branch for branch.
import type { Settings } from '../../store';
import { passesFilters, regionKnown, showServices } from '../results/filter';
import type { Marks } from '../results/marks';
import type { Availability, Catalogue, Show } from '../types';

export type HiddenReason = 'not-for-me' | 'services' | 'filters' | 'not-rated';

export const REASON_TEXT: Record<HiddenReason, string> = {
    'not-for-me': 'Marked Not for me',
    services: 'Not on your services',
    filters: 'Hidden by your filters',
    'not-rated': 'Not rated: your list shows only rated shows',
};

/** Why streaming can't be worked out, for one note over every result instead of a line on each. */
export type StreamingNote = 'no-region' | 'no-availability';

export function streamingNote(a: Availability | null, s: Settings): StreamingNote | null {
    if (a === null) return 'no-availability';
    return regionKnown(a, s) ? null : 'no-region';
}

/**
 * null exactly when the Shows list would show this show now, else why it doesn't. When streaming
 * can't be known (see `streamingNote`), the services step is skipped: the list has no cards then,
 * and a line on every row would say nothing.
 */
export function hiddenReason(show: Show, c: Catalogue, a: Availability | null, s: Settings, marks: Marks): HiddenReason | null {
    // "Only shows I've rated" lists every rated show, whatever the other filters say.
    if (s.ratedOnly) return marks.ratings.has(show.id) ? null : 'not-rated';
    if (marks.hidden.has(show.id)) return 'not-for-me';
    if (a !== null && regionKnown(a, s) && showServices(show, a, s).length === 0) return 'services';
    if (!passesFilters(show, s, c, marks)) return 'filters';
    return null;
}
