// On air this week, by the phone's own days. airingDays lists every entry; splitWeek then puts
// watch-listed shows first and keeps the rest to shows on the person's services or on TV.
import type { RatingValue, Settings } from '../../store';
import { byName, showServices } from '../results/filter';
import type { Marks } from '../results/marks';
import type { AiringEntry, AllDayReason, Availability, Catalogue, Show } from '../types';

export interface AiringRow {
    show: Show;
    /** Local time, 'Streams any time' for a streaming drop, or 'All day' (see allDayTime). */
    time: string;
    /** 'S4 E7', 'S5 E1 · Premiere' or 'New episode'. */
    episode: string;
    title: string | null;
    station: string | null;
    /** The first of the person's services the show streams on. */
    service: string | null;
    /** The LWTV score, or null for none. */
    score: number | null;
    allDay: boolean;
    /** Why it's all-day, or null when timed or the reason is unknown. */
    allDayReason: AllDayReason | null;
}

/**
 * An entry's all-day reason, or null for a timed entry or an unknown reason: a catalogue from before
 * LezWatch.TV 8.4.1 has none, and a value this app doesn't know reads as unknown too.
 */
export function allDayReason(entry: AiringEntry): AllDayReason | null {
    if (!entry.all_day) return null;
    const reason = entry.all_day_reason;
    return reason === 'streaming' || reason === 'no_time' ? reason : null;
}

/**
 * The time column for an all-day entry. A streaming drop is there to watch whenever. A broadcast with no
 * time, or an unknown reason, says "All day": it's true for both cases, where "Time TBA" would be wrong
 * for a streaming drop (it has no time to announce).
 */
export function allDayTime(reason: AllDayReason | null): string {
    return reason === 'streaming' ? 'Streams any time' : 'All day';
}

/**
 * This device's marks for an On air card. `rating` is its face, on the right. `line` is under the
 * episode: Not for me whenever the show is marked so, rated or not; otherwise Liked, but only for an
 * unrated show, since a rating's face already says whether it's liked.
 */
export interface AiringMark {
    rating: RatingValue | null;
    line: 'hidden' | 'liked' | null;
}

/** A step on the red-to-green scale: 1 is Hate's red, 3 Meh's yellow, 5 Love's green. */
export type Tone = 1 | 2 | 3 | 4 | 5;

/** A score's step on the scale, in bands of 20: 0–19 is red, 80–100 green. */
export function scoreTone(score: number): Tone {
    return Math.min(5, Math.max(1, Math.floor(score / 20) + 1)) as Tone;
}

/** The card's marks, or null for none. None while the device is still being read. */
export function airingMark(marks: Marks | null, id: number): AiringMark | null {
    if (!marks) return null;
    const rating = marks.ratings.get(id)?.value ?? null;
    const line = marks.hidden.has(id) ? 'hidden' : rating === null && marks.liked.has(id) ? 'liked' : null;
    return rating === null && line === null ? null : { rating, line };
}

export interface AiringDay {
    /** The local day, YYYY-MM-DD. */
    key: string;
    label: string;
    rows: AiringRow[];
}

function episodeText({ season, episode }: AiringEntry): string {
    if (season === null || episode === null) return 'New episode';
    return `S${season} E${episode}${episode === 1 ? ' · Premiere' : ''}`;
}

/** Day keys (YYYY-MM-DD) and their headings, in the phone's own days. `locale` undefined is the device's. */
function dayNames(timeZone: string, locale?: string) {
    // en-CA writes dates as YYYY-MM-DD.
    const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    // A key is already a local date, so it's read and written as UTC to leave it where it is.
    const heading = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    const label = (key: string) =>
        heading
            .formatToParts(new Date(`${key}T00:00:00Z`))
            .map((p) => (p.type === 'literal' ? p.value.replace(/,/g, '') : p.value))
            .join('');
    return { key: (d: Date) => dayKey.format(d), label, tonight: (key: string) => `Tonight · ${label(key)}` };
}

/** Today's key and its "Tonight · {date}" heading. `locale` undefined is the device's. */
export function tonightDay(now: Date, timeZone: string, locale?: string): { key: string; label: string } {
    const names = dayNames(timeZone, locale);
    const key = names.key(now);
    return { key, label: names.tonight(key) };
}

/**
 * The days with today first: an empty Tonight day goes before the rest when something airs later in
 * the week but nothing today, so tomorrow's group isn't read as tonight's. No days stays no days.
 */
export function withTonight(days: AiringDay[], today: { key: string; label: string }): AiringDay[] {
    if (days.length === 0 || days[0].key === today.key) return days;
    return [{ key: today.key, label: today.label, rows: [] }, ...days];
}

/** The days from today on. `locale` undefined is the device's. */
export function airingDays(
    c: Catalogue,
    a: Availability | null,
    s: Settings,
    now: Date,
    timeZone: string,
    locale?: string,
): AiringDay[] {
    const names = dayNames(timeZone, locale);
    const clock = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone });
    const today = names.key(now);
    const shows = new Map(c.shows.map((show) => [show.id, show]));

    const listed = c.airing.flatMap((entry) => {
        const show = shows.get(entry.show_id);
        if (!show) return [];
        const key = entry.all_day ? entry.air_date : names.key(new Date(entry.airs_at));
        return key < today ? [] : [{ key, entry, show }];
    });
    listed.sort(
        (x, y) =>
            x.key.localeCompare(y.key) ||
            Number(y.entry.all_day) - Number(x.entry.all_day) ||
            Date.parse(x.entry.airs_at) - Date.parse(y.entry.airs_at) ||
            byName.compare(x.show.title, y.show.title),
    );

    const days: AiringDay[] = [];
    for (const { key, entry, show } of listed) {
        let day = days[days.length - 1];
        if (day?.key !== key) {
            day = { key, label: key === today ? names.tonight(key) : names.label(key), rows: [] };
            days.push(day);
        }
        const service = a ? showServices(show, a, s)[0] : undefined;
        const reason = allDayReason(entry);
        day.rows.push({
            show,
            time: entry.all_day ? allDayTime(reason) : clock.format(new Date(entry.airs_at)),
            episode: episodeText(entry),
            title: entry.episode_title,
            station: c.terms.stations[show.stations[0]]?.name ?? null,
            service: service === undefined ? null : (a?.services[service]?.name ?? service),
            score: show.lwtv_score,
            allDay: entry.all_day,
            allDayReason: reason,
        });
    }
    return days;
}

/**
 * Whether a show counts for "Other shows on your services": it streams on one of the person's
 * services in their region, or it has a TV station. Station shows count with no availability
 * loaded or no region set, so the section is never emptied by a first run offline.
 */
export function onYourServices(show: Show, a: Availability | null, s: Settings): boolean {
    return show.stations.length > 0 || (a !== null && showServices(show, a, s).length > 0);
}

/**
 * The week split for This week. `yours` is every airing of a watch-listed show, on any service.
 * `others` is the rest, leaving out Not for me shows and shows not on the person's services or TV.
 * Each keeps the days' order and labels and drops days left empty. With no marks yet, `yours` is empty.
 */
export function splitWeek(
    days: AiringDay[],
    marks: Marks | null,
    a: Availability | null,
    s: Settings,
): { yours: AiringDay[]; others: AiringDay[] } {
    const pick = (keep: (row: AiringRow) => boolean) =>
        days.flatMap((day) => {
            const rows = day.rows.filter(keep);
            return rows.length === 0 ? [] : [{ ...day, rows }];
        });
    const mine = (id: number) => marks?.watchList.has(id) ?? false;
    return {
        yours: marks ? pick((row) => mine(row.show.id)) : [],
        others: pick((row) => !mine(row.show.id) && !marks?.hidden.has(row.show.id) && onYourServices(row.show, a, s)),
    };
}
