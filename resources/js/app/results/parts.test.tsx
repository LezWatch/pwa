// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SHOW_FROM_LIST } from '../router';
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
    weLove: false,
    service: 'Netflix',
    star: 'gold',
    starLabel: 'Gold star',
    serviceStar: 'Netflix · Gold star',
    score,
    warning: 'Low warning',
    hasWarning: true,
});

it('shows the score out of 100', () => {
    render(<ShowCard id={90001} title="The Lantern Years" text={text(84)} />);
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
    render(<ShowCard id={90001} title="Harbor Street" text={text(null)} />);
    const card = cardOf('Harbor Street');
    expect(card.textContent).toContain('N/A');
    expect(card.textContent).not.toContain('/ 100');
    expect(within(card).queryByRole('meter')).toBeNull();
});

it('renders no empty lines', () => {
    render(<ShowCard id={90001} title="Untitled" text={{ meta: '', trope: '', onAir: false, death: false, weLove: false, service: '', star: null, starLabel: '', serviceStar: '', score: 84, warning: '', hasWarning: false }} />);
    const card = cardOf('Untitled');
    const lines = Array.from(card.querySelectorAll('p'));
    expect(lines).toHaveLength(0);
    expect(card.textContent).toContain('84 / 100');
});

it('is a link to the show, named by its title first', () => {
    render(<ShowCard id={90001} title="The Lantern Years" text={text(84)} />);
    const link = screen.getByRole('link', { name: /^The Lantern Years/ });
    expect(link.getAttribute('href')).toBe('/show/90001');
    expect(link.contains(cardOf('The Lantern Years'))).toBe(true);
});

it('opens the show in place, marked as opened from the list, after telling the list', async () => {
    const onOpen = vi.fn(() => expect(location.pathname).toBe('/'));
    render(<ShowCard id={90001} title="The Lantern Years" text={text(84)} onOpen={onOpen} />);
    await userEvent.click(screen.getByRole('link', { name: /^The Lantern Years/ }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(location.pathname).toBe('/show/90001');
    expect(history.state).toEqual(SHOW_FROM_LIST);
});

it('leaves a modified click to the browser', () => {
    const onOpen = vi.fn();
    render(<ShowCard id={90001} title="The Lantern Years" text={text(84)} onOpen={onOpen} />);
    const link = screen.getByRole('link', { name: /^The Lantern Years/ });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
    expect(location.pathname).toBe('/');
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

it('reads This week, Shows, Filters, Settings, Help, with no Region item: region and services are in Settings', () => {
    render(<BottomNav current="shows" onFilters={() => {}} />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const items = [...nav.querySelectorAll('a, button')].map((el) => el.textContent);
    expect(items).toEqual(['This week', 'Shows', 'Filters', 'Settings', 'Help']);
    expect(within(nav).queryByRole('link', { name: 'Region' })).toBeNull();
});

it.each([
    ['tonight', 'This week'],
    ['tonight-list', 'This week'],
    ['shows', 'Shows'],
    ['show', 'Shows'],
    ['search', 'Shows'],
    ['not-for-me', 'Settings'],
] as const)('on %s, only %s is current', (current, name) => {
    render(<BottomNav current={current} />);
    const marked = screen.getByRole('navigation', { name: 'Main' }).querySelectorAll('[aria-current="page"]');
    expect([...marked].map((el) => el.textContent)).toEqual([name]);
});

it('on Shows, Tonight goes to /', async () => {
    history.replaceState(null, '', '/shows');
    render(<BottomNav current="shows" onFilters={() => {}} />);
    await userEvent.click(screen.getByRole('link', { name: 'This week' }));
    expect(location.pathname).toBe('/');
});

it('on Tonight, Shows goes to /shows and Tonight stays put', async () => {
    render(<BottomNav current="tonight" />);
    const push = vi.spyOn(history, 'pushState');
    await userEvent.click(screen.getByRole('link', { name: 'This week' }));
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
    await userEvent.click(screen.getByRole('link', { name: 'Shows' }));
    expect(location.pathname).toBe('/shows');
});

it('on a Tonight list opened from Tonight, the Tonight tab goes back', async () => {
    history.replaceState({ from: 'tonight' }, '', '/tonight/new');
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    render(<BottomNav current="tonight-list" />);
    await userEvent.click(screen.getByRole('link', { name: 'This week' }));
    expect(back).toHaveBeenCalledOnce();
    back.mockRestore();
});

it('on a Tonight list opened any other way, the Tonight tab goes to /', async () => {
    history.replaceState(null, '', '/tonight/rewatch');
    render(<BottomNav current="tonight-list" />);
    await userEvent.click(screen.getByRole('link', { name: 'This week' }));
    expect(location.pathname).toBe('/');
});

it('Help navigates to /help', async () => {
    render(<BottomNav current="shows" onFilters={() => {}} />);
    await userEvent.click(screen.getByRole('link', { name: 'Help' }));
    expect(location.pathname).toBe('/help');
});

it('on Help, Help is current and clicking it stays put', async () => {
    history.replaceState(null, '', '/help');
    const push = vi.spyOn(history, 'pushState');
    render(<BottomNav current="help" />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const help = within(nav).getByRole('link', { name: 'Help' });
    expect(help.getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Shows' }).getAttribute('aria-current')).toBeNull();
    expect(within(nav).getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBeNull();
    await userEvent.click(help);
    expect(location.pathname).toBe('/help');
    expect(push).not.toHaveBeenCalled();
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

it('on Settings, Settings is current, and Help navigates', async () => {
    history.replaceState(null, '', '/settings');
    render(<BottomNav current="settings" />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Shows' }).getAttribute('aria-current')).toBeNull();
    expect(within(nav).getByRole('link', { name: 'Help' }).getAttribute('aria-current')).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Help' }));
    expect(location.pathname).toBe('/help');
});

it('on the Not for me screen, Settings stays highlighted and tapping it goes to Settings', async () => {
    history.replaceState(null, '', '/settings/not-for-me');
    render(<BottomNav current="not-for-me" />);
    const settings = screen.getByRole('link', { name: 'Settings' });
    expect(settings.getAttribute('aria-current')).toBe('page');
    await userEvent.click(settings);
    expect(location.pathname).toBe('/settings');
});

it('on a show, Shows is current and goes back to the list it came from', async () => {
    history.replaceState(SHOW_FROM_LIST, '', '/show/90001');
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    render(<BottomNav current="show" />);
    const shows = screen.getByRole('link', { name: 'Shows' });
    expect(shows.getAttribute('aria-current')).toBe('page');
    await userEvent.click(shows);
    expect(back).toHaveBeenCalledOnce();
    back.mockRestore();
});

it('on a show, Filters goes to Shows asking for the sheet', async () => {
    history.replaceState(null, '', '/show/90001');
    render(<BottomNav current="show" />);
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(location.pathname).toBe('/shows');
    expect((history.state as { openFilters?: boolean } | null)?.openFilters).toBe(true);
});

it('on Settings, Filters goes to Shows asking for the sheet', async () => {
    history.replaceState(null, '', '/settings');
    render(<BottomNav current="settings" />);
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(location.pathname).toBe('/shows');
    expect((history.state as { openFilters?: boolean } | null)?.openFilters).toBe(true);
});

it('on Shows, Settings goes to /settings', async () => {
    render(<BottomNav current="shows" onFilters={() => {}} />);
    await userEvent.click(screen.getByRole('link', { name: 'Settings' }));
    expect(location.pathname).toBe('/settings');
});

it('shows only the summary lines that have something in them', () => {
    const { rerender } = render(<FilterSummary summary={{ genres: [], include: ['A', 'B'] }} />);
    const box = screen.getByRole('region', { name: 'Filter summary' });
    expect(box.textContent).toBe('Has at least one of: A, B');
    rerender(<FilterSummary summary={{ genres: ['Comedy'], include: [] }} />);
    expect(box.textContent).toBe('Genre is one of: Comedy');
    rerender(<FilterSummary summary={{ genres: [], include: [] }} />);
    expect(screen.queryByRole('region')).toBeNull();
});

it('puts the genre line first, each line on its own', () => {
    render(<FilterSummary summary={{ genres: ['Comedy', 'Drama'], include: ['A'] }} />);
    const lines = screen.getByRole('region', { name: 'Filter summary' }).querySelectorAll('p');
    expect([...lines].map((p) => p.textContent)).toEqual(['Genre is one of: Comedy, Drama', 'Has at least one of: A']);
    expect(lines[0].querySelector('strong')?.textContent).toBe('Genre is one of:');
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
    render(<ShowCard id={90001} title="Plain" text={{ ...text(50), star: null, starLabel: '', serviceStar: 'Netflix · No star' }} />);
    const card = cardOf('Plain');
    expect(within(card).queryByRole('img')).toBeNull();
    expect(card.textContent).toContain('Netflix');
    expect(card.textContent).not.toContain('No star');
});

it('shows a green on-air badge only for a show on the air', () => {
    const { rerender } = render(<ShowCard id={90001} title="Live" text={{ ...text(50), onAir: true }} />);
    const badge = within(cardOf('Live')).getByText('on-air');
    expect(badge.classList.contains('lw-badge--success')).toBe(true);
    rerender(<ShowCard id={90001} title="Live" text={{ ...text(50), onAir: false }} />);
    expect(screen.queryByText('on-air')).toBeNull();
});

it('writes nothing when there is no warning', () => {
    render(<ShowCard id={90001} title="Quiet" text={{ ...text(50), warning: 'No warning listed', hasWarning: false }} />);
    expect(cardOf('Quiet').textContent).not.toContain('No warning listed');
});

it('puts the on-air badge on the same line as the year and type', () => {
    render(<ShowCard id={90001} title="Live" text={{ ...text(50), onAir: true }} />);
    const badge = within(cardOf('Live')).getByText('on-air');
    expect(badge.closest('p')?.textContent).toBe('2021 · Drama on-air');
});

it('marks a Show We Love with a named heart in the header, after the star', () => {
    const { rerender } = render(<ShowCard id={90001} title="Beloved" text={{ ...text(50), weLove: true }} />);
    const card = cardOf('Beloved');
    const heart = within(card).getByRole('img', { name: 'A show we love' });
    expect(card.querySelector('header')?.contains(heart)).toBe(true);
    expect(heart.classList.contains('lw-app-titlelove')).toBe(true);
    const star = within(card).getByRole('img', { name: 'Gold star' });
    expect(star.compareDocumentPosition(heart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    rerender(<ShowCard id={90001} title="Beloved" text={{ ...text(50), weLove: false }} />);
    expect(screen.queryByRole('img', { name: 'A show we love' })).toBeNull();
});

it('marks a death with a named skull in the header', () => {
    const { rerender } = render(<ShowCard id={90001} title="Grim" text={{ ...text(50), death: true }} />);
    const card = cardOf('Grim');
    const skull = within(card).getByRole('img', { name: 'A queer character dies' });
    expect(card.querySelector('header')?.contains(skull)).toBe(true);
    rerender(<ShowCard id={90001} title="Grim" text={{ ...text(50), death: false }} />);
    expect(screen.queryByRole('img', { name: 'A queer character dies' })).toBeNull();
});
