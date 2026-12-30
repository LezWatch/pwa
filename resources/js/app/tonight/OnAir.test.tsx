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

const row = (s: AiringRow['show']): AiringRow => ({
    show: s,
    time: 'All day',
    episode: 'S4 E7',
    title: null,
    station: null,
    service: null,
    score: s.lwtv_score,
    allDay: true,
});

const days: AiringDay[] = [{ key: '2027-01-01', label: 'Fri Jan 1', rows: [rated, liked, hidden, plain].map(row) }];

const marks: Marks = {
    ...NO_MARKS,
    ratings: new Map([[rated.id, { value: 5, ratedAt: 1 }]]),
    rated: new Set([rated.id]),
    liked: new Set([rated.id, liked.id]),
    hidden: new Set([hidden.id]),
};

const card = (title: string) => screen.getByRole('link', { name: new RegExp(`^All day ${title}`) });

it("shows each card's LWTV score, or N/A for none", () => {
    render(<OnAir days={days} marks={marks} onShow={vi.fn()} />);
    expect(within(card('Rated Show')).getByRole('meter', { name: 'LWTV score out of 100' })).toHaveProperty('ariaValueNow', '84');
    expect(card('Liked Show').textContent).toContain('61 / 100');
    expect(card('Hidden Show').textContent).toContain('N/A');
});

it('shows a rated show its face only, not Liked as well', () => {
    render(<OnAir days={days} marks={marks} onShow={vi.fn()} />);
    const text = card('Rated Show').textContent;
    expect(text).toContain('Your rating: Love');
    expect(text).not.toMatch(/Liked/);
});

it('says Liked for an unrated liked show, and Not for me for a hidden one', () => {
    render(<OnAir days={days} marks={marks} onShow={vi.fn()} />);
    expect(card('Liked Show').textContent).toContain('Liked');
    expect(card('Hidden Show').textContent).toContain('Not for me');
});

it('shows no mark for a show with none, nor any while the device is still being read', () => {
    render(<OnAir days={days} marks={marks} onShow={vi.fn()} />);
    expect(card('Plain Show').querySelector('.lw-app-tonight__mark')).toBeNull();
    cleanup();
    render(<OnAir days={days} onShow={vi.fn()} />);
    expect(document.querySelector('.lw-app-tonight__mark')).toBeNull();
});
