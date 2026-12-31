// On air this week, by the phone's own days. airingDays lists every entry; splitWeek then puts
// watch-listed shows first and keeps the rest to shows on the person's services or on TV.
import type { RatingValue, Settings } from '../../store';
import { byName, showServices } from '../results/filter';
import type { Marks } from '../results/marks';
import type { AiringEntry, Availability, Catalogue, Show } from '../types';

export interface AiringRow {
    show: Show;
    /** Local time, or 'All day'. */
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

/** The days from today on. `locale` undefined is the device's. */
export function airingDays(
    c: Catalogue,
    a: Availability | null,
    s: Settings,
    now: Date,
    timeZone: string,
    locale?: string,
): AiringDay[] {
    // en-CA writes dates as YYYY-MM-DD.
    const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    const clock = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone });
    // A key is already a local date, so it's read and written as UTC to leave it where it is.
    const heading = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    const dayLabel = (key: string) =>
        heading
            .formatToParts(new Date(`${key}T00:00:00Z`))
            .map((p) => (p.type === 'literal' ? p.value.replace(/,/g, '') : p.value))
            .join('');

    const today = dayKey.format(now);
    const shows = new Map(c.shows.map((show) => [show.id, show]));

    const listed = c.airing.flatMap((entry) => {
        const show = shows.get(entry.show_id);
        if (!show) return [];
        const key = entry.all_day ? entry.air_date : dayKey.format(new Date(entry.airs_at));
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
            day = { key, label: key === today ? `Tonight · ${dayLabel(key)}` : dayLabel(key), rows: [] };
            days.push(day);
        }
        const service = a ? showServices(show, a, s)[0] : undefined;
        day.rows.push({
            show,
            time: entry.all_day ? 'All day' : clock.format(new Date(entry.airs_at)),
            episode: episodeText(entry),
            title: entry.episode_title,
            station: c.terms.stations[show.stations[0]]?.name ?? null,
            service: service === undefined ? null : (a?.services[service]?.name ?? service),
            score: show.lwtv_score,
            allDay: entry.all_day,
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
