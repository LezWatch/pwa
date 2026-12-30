// On air this week, by the phone's own days. Every entry counts: no filters, not even Not for me.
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
 * This device's mark for an On air card: its rating, else Not for me, else Liked. A rating
 * already says whether the show is liked, so a rated show shows only its face.
 */
export type AiringMark = { kind: 'rated'; value: RatingValue } | { kind: 'hidden' } | { kind: 'liked' };

/** The card's mark, or null for none. None while the device is still being read. */
export function airingMark(marks: Marks | null, id: number): AiringMark | null {
    if (!marks) return null;
    const rating = marks.ratings.get(id);
    if (rating) return { kind: 'rated', value: rating.value };
    if (marks.hidden.has(id)) return { kind: 'hidden' };
    if (marks.liked.has(id)) return { kind: 'liked' };
    return null;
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
