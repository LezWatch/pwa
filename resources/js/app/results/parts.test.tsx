// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BottomNav } from './BottomNav';
import { ChipRow } from './ChipRow';
import { FilterSummary } from './FilterSummary';
import { ShowCard } from './ShowCard';
import type { CardText, Chip } from './labels';

beforeEach(() => history.replaceState(null, '', '/'));
afterEach(cleanup);

// The title is split so the star stays with its last word, and the heading's name ends with the star's.
const cardOf = (title: string) =>
    screen.getByRole('heading', { name: new RegExp(`^${title}`) }).closest('article') as HTMLElement;

const text = (score: number | null): CardText => ({
    meta: '2021 · Drama',
    trope: 'Period drama',
    onAir: false,
    death: false,
    service: 'Netflix',
    star: 'gold',
    starLabel: 'Gold star',
    score,
    warning: 'Low warning',
});

it('shows the score out of 100', () => {
    render(<ShowCard title="The Lantern Years" text={text(84)} />);
    const card = cardOf('The Lantern Years');
    expect(card.textContent).toContain('84 / 100');
    expect(card.textContent).toContain('Low warning');
    expect(card.textContent).toContain('Period drama');
    expect(card.textContent).toContain('Netflix');
    // The tier is the icon alone: its name is for screen readers, and no word is written out.
    expect(within(card).getByRole('img', { name: 'Gold star' }).classList.contains('lw-app-titlestar--gold')).toBe(true);
    // The star sits in the header by the name, not in the body.
    expect(card.querySelector('header')?.contains(within(card).getByRole('img', { name: 'Gold star' }))).toBe(true);
    expect(card.querySelector('.lw-card__body')?.querySelector('svg')).toBeNull();
    const meter = within(card).getByRole('meter');
    expect(meter.getAttribute('aria-valuenow')).toBe('84');
});

it('shows N/A when there is no score', () => {
    render(<ShowCard title="Harbor Street" text={text(null)} />);
    const card = cardOf('Harbor Street');
    expect(card.textContent).toContain('N/A');
    expect(card.textContent).not.toContain('/ 100');
    expect(within(card).queryByRole('meter')).toBeNull();
});

it('renders no empty lines', () => {
    render(<ShowCard title="Untitled" text={{ meta: '', trope: '', onAir: false, death: false, service: '', star: null, starLabel: '', score: 84, warning: '' }} />);
    const card = cardOf('Untitled');
    const lines = Array.from(card.querySelectorAll('p'));
    expect(lines).toHaveLength(0);
    expect(card.textContent).toContain('84 / 100');
});

const chips: Chip[] = [
    { key: 'a', icon: '✓', text: 'Law enforcement', name: 'Law enforcement, included, open filters', removeName: 'Remove Law enforcement', remove: { tropes: {} } },
    { key: 'b', icon: null, text: 'Hiding High', name: 'Hiding High, open filters', removeName: 'Remove Hiding High', remove: { triggers: 'show-all' } },
];

it('names chips accessibly and reports the clicked button', async () => {
    const onOpen = vi.fn();
    render(<ChipRow chips={chips} onOpen={onOpen} onRemove={vi.fn()} />);
    const group = screen.getByRole('group', { name: 'Active filters' });
    const chip = within(group).getByRole('button', { name: 'Law enforcement, included, open filters' });
    await userEvent.click(chip);
    expect(onOpen).toHaveBeenCalledWith(chip);
    const filters = within(group).getByRole('button', { name: 'Filters' });
    await userEvent.click(filters);
    expect(onOpen).toHaveBeenLastCalledWith(filters);
});

it('has four nav items, Shows current', () => {
    render(<BottomNav current="shows" onFilters={() => {}} />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link').length + within(nav).getAllByRole('button').length).toBe(4);
    expect(within(nav).getByRole('link', { name: 'Shows' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBeNull();
});

it('Region navigates to setup step 1', async () => {
    render(<BottomNav current="shows" onFilters={() => {}} />);
    await userEvent.click(screen.getByRole('link', { name: 'Region' }));
    expect(location.pathname).toBe('/setup/1');
});

it('Shows click stays put and Filters calls onFilters', async () => {
    const onFilters = vi.fn();
    render(<BottomNav current="shows" onFilters={onFilters} />);
    await userEvent.click(screen.getByRole('link', { name: 'Shows' }));
    expect(location.pathname).toBe('/');
    const button = screen.getByRole('button', { name: 'Filters' });
    await userEvent.click(button);
    expect(onFilters).toHaveBeenCalledWith(button);
});

it('on Settings, Settings is current, and Region and Settings navigate', async () => {
    history.replaceState(null, '', '/settings');
    render(<BottomNav current="settings" />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Shows' }).getAttribute('aria-current')).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Region' }));
    expect(location.pathname).toBe('/setup/1');
    expect((history.state as { from?: string } | null)?.from).toBe('settings');
});

it('on Settings, Filters goes to Shows asking for the sheet', async () => {
    history.replaceState(null, '', '/settings');
    render(<BottomNav current="settings" />);
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(location.pathname).toBe('/');
    expect((history.state as { openFilters?: boolean } | null)?.openFilters).toBe(true);
});

it('on Shows, Settings goes to /settings', async () => {
    render(<BottomNav current="shows" onFilters={() => {}} />);
    await userEvent.click(screen.getByRole('link', { name: 'Settings' }));
    expect(location.pathname).toBe('/settings');
});

it('shows only the summary lines that have something in them', () => {
    const { rerender } = render(<FilterSummary summary={{ include: ['A', 'B'], hiding: [] }} />);
    const box = screen.getByRole('region', { name: 'Filter summary' });
    expect(box.textContent).toBe('Has at least one of: A, B');
    rerender(<FilterSummary summary={{ include: [], hiding: ['C'] }} />);
    expect(box.textContent).toBe('Hiding: C');
    rerender(<FilterSummary summary={{ include: [], hiding: [] }} />);
    expect(screen.queryByRole('region')).toBeNull();
});

it('a chip has a separate remove button that reports its change', async () => {
    const onOpen = vi.fn();
    const onRemove = vi.fn();
    render(<ChipRow chips={chips} onOpen={onOpen} onRemove={onRemove} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Hiding High' }));
    expect(onRemove).toHaveBeenCalledWith({ triggers: 'show-all' });
    expect(onOpen).not.toHaveBeenCalled();
});

it('shows no star for a show without a star', () => {
    render(<ShowCard title="Plain" text={{ ...text(50), star: null, starLabel: '' }} />);
    const card = cardOf('Plain');
    expect(within(card).queryByRole('img')).toBeNull();
    expect(card.textContent).toContain('Netflix');
    expect(card.textContent).not.toContain('No star');
});

it('shows a green on-air badge only for a show on the air', () => {
    const { rerender } = render(<ShowCard title="Live" text={{ ...text(50), onAir: true }} />);
    const badge = within(cardOf('Live')).getByText('on-air');
    expect(badge.classList.contains('lw-badge--success')).toBe(true);
    rerender(<ShowCard title="Live" text={{ ...text(50), onAir: false }} />);
    expect(screen.queryByText('on-air')).toBeNull();
});

it('writes nothing when there is no warning', () => {
    render(<ShowCard title="Quiet" text={{ ...text(50), warning: '' }} />);
    expect(cardOf('Quiet').textContent).not.toContain('No warning listed');
});

it('puts the on-air badge on the same line as the year and type', () => {
    render(<ShowCard title="Live" text={{ ...text(50), onAir: true }} />);
    const badge = within(cardOf('Live')).getByText('on-air');
    expect(badge.closest('p')?.textContent).toBe('2021 · Drama on-air');
});

it('marks a death with a named skull in the header', () => {
    const { rerender } = render(<ShowCard title="Grim" text={{ ...text(50), death: true }} />);
    const card = cardOf('Grim');
    const skull = within(card).getByRole('img', { name: 'A queer character dies' });
    expect(card.querySelector('header')?.contains(skull)).toBe(true);
    rerender(<ShowCard title="Grim" text={{ ...text(50), death: false }} />);
    expect(screen.queryByRole('img', { name: 'A queer character dies' })).toBeNull();
});
