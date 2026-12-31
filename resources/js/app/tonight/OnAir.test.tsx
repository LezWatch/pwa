// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NO_MARKS, type Marks } from '../results/marks';
import { show } from '../search/test-helpers';
import type { AiringDay, AiringRow } from './airing';
import { OnAir } from './OnAir';

afterEach(cleanup);

const rated = show('Rated Show', { lwtv_score: 84 });
const liked = show('Liked Show', { lwtv_score: 61 });
const hidden = show('Hidden Show', { lwtv_score: null });
const plain = show('Plain Show', { lwtv_score: 40 });
const ratedHidden = show('Rated Hidden Show', { lwtv_score: 12 });

const row = (s: AiringRow['show']): AiringRow => ({
    show: s,
    time: 'All day',
    episode: 'S4 E7',
    title: null,
    station: null,
    service: null,
    score: s.lwtv_score,
    allDay: true,
    allDayReason: null,
});

const days: AiringDay[] = [{ key: '2027-01-01', label: 'Fri Jan 1', rows: [rated, liked, hidden, plain, ratedHidden].map(row) }];

const marks: Marks = {
    ...NO_MARKS,
    ratings: new Map([
        [rated.id, { value: 5, ratedAt: 1 }],
        [ratedHidden.id, { value: 1, ratedAt: 1 }],
    ]),
    rated: new Set([rated.id, ratedHidden.id]),
    liked: new Set([rated.id, liked.id]),
    hidden: new Set([hidden.id, ratedHidden.id]),
};

const section = { id: 'lw-test-onair', heading: 'Other shows on your services', empty: 'Nothing else on your services this week.', prefix: 'air' } as const;

const card = (title: string) => screen.getByText(title, { selector: '.lw-app-tonight__ep-show' }).closest('a') as HTMLElement;

const score = (title: string) => card(title).querySelector('.lw-app-tonight__score')?.textContent;

const ring = (title: string) => card(title).querySelector('.lw-app-tonight__score');

it("shows each card's LWTV score in a ring that fills to it, and a dash in an empty ring for none", () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    expect(score('Rated Show')).toBe('LWTV score 84 out of 100');
    expect(score('Liked Show')).toBe('LWTV score 61 out of 100');
    expect(ring('Rated Show')?.querySelector('.lw-app-tonight__ring-arc')?.getAttribute('stroke-dasharray')).toBe('84 100');
    expect(score('Hidden Show')).toBe('No LWTV score–');
    expect(ring('Hidden Show')?.querySelector('.lw-app-tonight__ring-arc')).toBeNull();
    // The dash is for the eye; a screen reader hears "No LWTV score".
    expect(within(card('Hidden Show')).getByText('–').getAttribute('aria-hidden')).toBe('true');
});

it("boxes every ring as LWTV's, with the label for the eye only, and keeps the face outside the box", () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    for (const title of ['Rated Show', 'Hidden Show']) {
        const box = card(title).querySelector('.lw-app-tonight__lwtv');
        expect(box?.querySelector('.lw-app-tonight__lwtv-label')?.textContent).toBe('LWTV');
        expect(box?.querySelector('.lw-app-tonight__lwtv-label')?.getAttribute('aria-hidden')).toBe('true');
        expect(box?.contains(ring(title))).toBe(true);
    }
    const face = within(card('Rated Show')).getByRole('img', { name: 'Your rating: Love' });
    expect(face.closest('.lw-app-tonight__lwtv')).toBeNull();
});

it('colors the ring by the score, red to green, and leaves an empty ring uncolored', () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    expect(ring('Rated Show')?.classList).toContain('lw-app-tone--5');
    expect(ring('Liked Show')?.classList).toContain('lw-app-tone--4');
    expect(ring('Plain Show')?.classList).toContain('lw-app-tone--3');
    expect(ring('Rated Hidden Show')?.classList).toContain('lw-app-tone--1');
    expect(ring('Hidden Show')?.className).toBe('lw-app-tonight__score');
});

it("colors a rating's face by the rating: Love green, Hate red", () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    expect(within(card('Rated Show')).getByRole('img', { name: 'Your rating: Love' }).classList).toContain('lw-app-tone--5');
    expect(within(card('Rated Hidden Show')).getByRole('img', { name: 'Your rating: Hate' }).classList).toContain('lw-app-tone--1');
});

it('mutes a Not for me card, rated or not, and marks it with the Not for me pill', () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    for (const title of ['Hidden Show', 'Rated Hidden Show']) {
        expect(card(title).classList).toContain('lw-app-tonight__row--hidden');
        expect(card(title).querySelector('.lw-app-tonight__mark--hidden')?.textContent).toBe('Not for me');
    }
    expect(card('Rated Show').classList).not.toContain('lw-app-tonight__row--hidden');
    expect(card('Liked Show').classList).not.toContain('lw-app-tonight__row--hidden');
});

it("puts a rated show's face above its score, named for screen readers, and no Liked line", () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    const rated = card('Rated Show');
    const face = within(rated).getByRole('img', { name: 'Your rating: Love' });
    expect(face.closest('.lw-app-tonight__side')?.lastElementChild?.classList).toContain('lw-app-tonight__lwtv');
    expect(rated.textContent).not.toMatch(/Liked/);
    expect(rated.querySelector('.lw-app-tonight__mark')).toBeNull();
});

it('says Liked for an unrated liked show, and Not for me for a hidden one', () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    expect(card('Liked Show').textContent).toContain('Liked');
    expect(card('Hidden Show').textContent).toContain('Not for me');
});

it('shows no mark or face for a show with none, nor any while the device is still being read', () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    expect(card('Plain Show').querySelector('.lw-app-tonight__mark, .lw-app-tonight__face')).toBeNull();
    cleanup();
    render(<OnAir {...section} days={days} onShow={vi.fn()} />);
    expect(document.querySelector('.lw-app-tonight__mark, .lw-app-tonight__face')).toBeNull();
    expect(score('Rated Show')).toBe('LWTV score 84 out of 100');
});

it('uses the given heading and empty text', () => {
    render(<OnAir {...section} heading="Your shows on air this week" empty="None of your shows air this week." days={[]} onShow={vi.fn()} />);
    expect(screen.getByRole('region', { name: 'Your shows on air this week' })).toBeTruthy();
    expect(screen.getByText('None of your shows air this week.')).toBeTruthy();
});

it('shows no empty line when given none', () => {
    render(<OnAir {...section} empty={null} days={[]} onShow={vi.fn()} />);
    expect(screen.getByRole('region', { name: 'Other shows on your services' })).toBeTruthy();
    expect(document.querySelector('.lw-app-tonight__none')).toBeNull();
});

it('opener uses the prefix, and mine marks every row', () => {
    const onShow = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    render(<OnAir {...section} prefix="mine" mine days={days} onShow={onShow} />);
    const row = card('Plain Show');
    expect(row.getAttribute('data-opener')).toBe('mine:2027-01-01:3');
    expect(row.classList).toContain('lw-app-tonight__row--mine');
    row.click();
    expect(onShow).toHaveBeenCalledWith(expect.anything(), plain.id, 'mine:2027-01-01:3');
});

it('leaves rows unmarked without mine', () => {
    render(<OnAir {...section} days={days} onShow={vi.fn()} />);
    expect(card('Plain Show').getAttribute('data-opener')).toBe('air:2027-01-01:3');
    expect(document.querySelector('.lw-app-tonight__row--mine')).toBeNull();
});

it('says Nothing new on tonight under an empty Tonight day, before the later days', () => {
    const week: AiringDay[] = [{ key: '2026-12-31', label: 'Tonight · Thu Dec 31', rows: [] }, ...days];
    render(<OnAir {...section} days={week} onShow={vi.fn()} />);
    const [tonight, later] = screen.getAllByRole('heading', { level: 3 });
    expect(tonight.textContent).toBe('Tonight · Thu Dec 31');
    expect(tonight.nextElementSibling?.textContent).toBe('Nothing new on tonight.');
    expect(tonight.closest('.lw-app-tonight__day')?.querySelector('ul')).toBeNull();
    expect(later.textContent).toBe('Fri Jan 1');
    // Not the week's empty line: the section has rows.
    expect(screen.queryByText('Nothing else on your services this week.')).toBeNull();
});

it('labels a rated face You for the eye, set like the LWTV label, and only where there is a face', () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    const face = within(card('Rated Show')).getByRole('img', { name: 'Your rating: Love' });
    const label = face.closest('.lw-app-tonight__you')?.querySelector('.lw-app-tonight__you-label');
    expect(label?.textContent).toBe('You');
    // Hidden from screen readers, which already hear "Your rating".
    expect(label?.getAttribute('aria-hidden')).toBe('true');
    expect(label?.closest('.lw-app-tonight__lwtv')).toBeNull();
    for (const title of ['Liked Show', 'Plain Show', 'Hidden Show']) {
        expect(card(title).querySelector('.lw-app-tonight__you')).toBeNull();
    }
});

it("reads the card's rating as yours, before the LWTV score", () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    // jsdom joins the spans without spaces, so only the order is pinned.
    expect(screen.getByRole('link', { name: /^All day Rated Show.*Your rating: Love\s*LWTV score\s*84\s*out of 100$/ })).toBe(card('Rated Show'));
    expect(screen.getByRole('link', { name: /^All day Rated Hidden Show.*Not for me\s*Your rating: Hate\s*LWTV score\s*12/ })).toBe(
        card('Rated Hidden Show'),
    );
    // "You" itself is never read.
    expect(screen.queryByRole('link', { name: /\bYou\b/ })).toBeNull();
});

const rateLinks = () => screen.queryAllByRole('link', { name: /^Rate it/ });

it('offers Rate it only on a liked show with no rating, named for the show, beside the card and not inside it', () => {
    render(<OnAir {...section} days={days} marks={marks} onShow={vi.fn()} />);
    const links = rateLinks();
    expect(links.map((a) => a.textContent)).toEqual(['Rate it: Liked Show']);
    const [rate] = links;
    expect(screen.getByRole('link', { name: 'Rate it: Liked Show' })).toBe(rate);
    expect(rate.getAttribute('href')).toBe(`/show/${liked.id}`);
    // Never a link inside a link: the card's link and Rate it are neighbours in the row.
    expect(rate.parentElement?.closest('a')).toBeNull();
    expect(card('Liked Show').contains(rate)).toBe(false);
    expect(rate.closest('li')).toBe(card('Liked Show').closest('li'));
    expect(rate.closest('li')?.classList).toContain('lw-app-tonight__item--rate');
    // Rated (liked or not), Not for me and unmarked shows have none.
    for (const title of ['Rated Show', 'Hidden Show', 'Plain Show', 'Rated Hidden Show']) {
        expect(card(title).closest('li')?.querySelector('.lw-app-tonight__rate')).toBeNull();
    }
});

it('offers no Rate it while the device is still being read', () => {
    render(<OnAir {...section} days={days} onShow={vi.fn()} />);
    expect(rateLinks()).toEqual([]);
});

it("opens the show to rate it with the row's own Rate it opener, in either section", () => {
    for (const prefix of ['air', 'mine'] as const) {
        const onShow = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
        render(<OnAir {...section} prefix={prefix} days={days} marks={marks} onShow={onShow} />);
        const [rate] = rateLinks();
        expect(rate.getAttribute('data-opener')).toBe(`${prefix}:2027-01-01:1:rate`);
        rate.click();
        expect(onShow).toHaveBeenCalledTimes(1);
        expect(onShow).toHaveBeenCalledWith(expect.anything(), liked.id, `${prefix}:2027-01-01:1:rate`, true);
        // The card itself still opens the show the usual way.
        card('Liked Show').click();
        expect(onShow).toHaveBeenLastCalledWith(expect.anything(), liked.id, `${prefix}:2027-01-01:1`);
        cleanup();
    }
});

it('draws an all-day time as a chip, with a play mark for a streaming drop, and a timed one as plain text', () => {
    const timed = show('Timed Show');
    const streaming = show('Streaming Show');
    const noTime = show('No Time Show');
    const unknown = show('Unknown Show');
    const rows: AiringRow[] = [
        { ...row(timed), time: '8:00 PM', allDay: false },
        { ...row(streaming), time: 'Streams any time', allDayReason: 'streaming', service: 'Paramount+ with Showtime' },
        { ...row(noTime), time: 'All day', allDayReason: 'no_time' },
        { ...row(unknown), time: 'All day' },
    ];
    render(<OnAir {...section} days={[{ key: '2027-01-01', label: 'Fri Jan 1', rows }]} onShow={vi.fn()} />);
    const time = (title: string) => card(title).querySelector('.lw-app-tonight__time') as HTMLElement;

    expect(time('Timed Show').textContent).toBe('8:00 PM');
    expect(time('Timed Show').classList.contains('lw-app-tonight__time--all-day')).toBe(false);

    expect(time('Streaming Show').textContent).toBe('Streams any time');
    expect(time('Streaming Show').classList.contains('lw-app-tonight__time--all-day')).toBe(true);
    // The mark is for the eye; the words say it.
    expect(time('Streaming Show').querySelector('svg[data-icon="play"]')?.getAttribute('aria-hidden')).toBe('true');
    expect(within(card('Streaming Show')).getByText('Also on Paramount+ with Showtime')).toBeTruthy();

    for (const title of ['No Time Show', 'Unknown Show']) {
        expect(time(title).textContent).toBe('All day');
        expect(time(title).classList.contains('lw-app-tonight__time--all-day')).toBe(true);
        expect(time(title).querySelector('svg')).toBeNull();
    }
    expect(screen.getByRole('link', { name: /^Streams any time Streaming Show/ })).toBe(card('Streaming Show'));
});
