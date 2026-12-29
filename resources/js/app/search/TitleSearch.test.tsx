// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import { defaultSettings, noteFeature, type Settings } from '../../store';
import { NO_MARKS, type Marks } from '../results/marks';
import type { Availability, Catalogue, Show } from '../types';
import { catalogue, show } from './test-helpers';
import { TitleSearch, yearsText, type TitleSearchProps } from './TitleSearch';

vi.mock('../../store', async (orig) => ({
    ...(await orig<typeof import('../../store')>()),
    noteFeature: vi.fn(async () => {}),
}));

const a = availabilityFixture as unknown as Availability;
const settings: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: 'all' };

// Ids from the availability fixture, so services are known: 90001 streams in the US.
const carmilla = show('Carmilla', { id: 90001, year_start: 2014, year_end: 2016 });
const vampire = show('Zed', { id: 90002, tropes: [1] });
const dracula = show('Dracula', { id: 90003, tropes: [1] });
const c = catalogue([carmilla, vampire, dracula], { tropes: { 1: 'Vampires' } });

function Harness(props: Partial<TitleSearchProps> & { initial?: string }) {
    const [query, setQuery] = useState(props.initial ?? '');
    return (
        <TitleSearch
            catalogue={c}
            availability={a}
            settings={settings}
            marks={NO_MARKS}
            onPick={() => {}}
            {...props}
            query={query}
            onQuery={(q) => {
                setQuery(q);
                props.onQuery?.(q);
            }}
        />
    );
}

const input = () => screen.getByRole('searchbox', { name: 'Search shows' });
const rows = () => screen.queryAllByRole('listitem');

beforeEach(() => {
    vi.mocked(noteFeature).mockClear();
});
afterEach(cleanup);

it('shows the hint and no count for an empty query', () => {
    render(<Harness />);
    expect(screen.getByText('Search titles, tropes, genres and networks.')).toBeTruthy();
    expect(rows()).toHaveLength(0);
});

it('calls onQuery and announces the count in a polite live region', async () => {
    const onQuery = vi.fn();
    render(<Harness onQuery={onQuery} />);
    await userEvent.type(input(), 'carm');
    expect(onQuery).toHaveBeenLastCalledWith('carm');
    const status = screen.getByText('1 show');
    expect(status.getAttribute('aria-live')).toBe('polite');
    await userEvent.clear(input());
    await userEvent.type(input(), 'vamp');
    expect(screen.getByText('2 shows')).toBeTruthy();
});

it('says when nothing matches', () => {
    render(<Harness initial="zzz" />);
    expect(screen.getByText('No shows match “zzz”.')).toBeTruthy();
});

it('shows the hidden reason, the matched term, and the reason over the term', () => {
    const marks: Marks = { ...NO_MARKS, hidden: new Set([carmilla.id, dracula.id]) };
    render(<Harness initial="vamp" marks={marks} />);
    const [d, z] = rows();
    expect(within(d).getByText('Dracula')).toBeTruthy();
    expect(within(d).getByText('Marked Not for me')).toBeTruthy();
    expect(within(d).queryByText('Trope: Vampires')).toBeNull();
    expect(within(z).getByText('Trope: Vampires')).toBeTruthy();
});

it('shows years and the watched check', () => {
    const marks: Marks = { ...NO_MARKS, watched: new Set([carmilla.id]) };
    render(<Harness initial="carm" marks={marks} />);
    const row = rows()[0];
    expect(within(row).getByText('2014–2016')).toBeTruthy();
    expect(within(row).getByRole('img', { name: 'Watched' })).toBeTruthy();
});

it('shows the no-region note with a link to choose a country', () => {
    render(<Harness initial="carm" settings={{ ...settings, region: null }} />);
    const link = screen.getByRole('link', { name: 'Choose your country' });
    expect(link.getAttribute('href')).toBe('/setup/1');
    // Styled as a full-size target, not a small inline link.
    expect(link.classList.contains('lw-app-search__country')).toBe(true);
    expect(screen.getByText(/to see which shows you can stream\./)).toBeTruthy();
});

it('shows the no-availability note', () => {
    render(<Harness initial="carm" availability={null} />);
    expect(screen.getByText("Streaming details aren't available right now, so this can't say what's on your services.")).toBeTruthy();
});

it('shows 40 rows, then Show more adds 40 and focuses the first added; a new query goes back to 40', async () => {
    const many: Show[] = Array.from({ length: 90 }, (_, i) => show(`Girl ${String(i).padStart(2, '0')}`));
    render(<Harness initial="girl" catalogue={catalogue(many)} />);
    expect(rows()).toHaveLength(40);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(rows()).toHaveLength(80);
    expect(document.activeElement).toBe(within(rows()[40]).getByRole('link'));
    await userEvent.type(input(), 's');
    await userEvent.clear(input());
    await userEvent.type(input(), 'girl');
    expect(rows()).toHaveLength(40);
});

it('calls onPick on a plain click, and leaves a modified click to the browser', async () => {
    const onPick = vi.fn();
    render(<Harness initial="carm" onPick={onPick} />);
    const link = screen.getByRole('link', { name: /Carmilla/ });
    expect(link.getAttribute('href')).toBe('/show/90001');
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(onPick).toHaveBeenCalledWith(carmilla, 40);
    onPick.mockClear();
    fireEvent.click(link, { metaKey: true });
    fireEvent.click(link, { ctrlKey: true });
    expect(onPick).not.toHaveBeenCalled();
});

it('starts at initialShown rows, and tells onPick how many were shown', async () => {
    const many: Show[] = Array.from({ length: 90 }, (_, i) => show(`Girl ${String(i).padStart(2, '0')}`));
    const onPick = vi.fn();
    render(<Harness initial="girl" catalogue={catalogue(many)} initialShown={80} onPick={onPick} />);
    expect(rows()).toHaveLength(80);
    await userEvent.click(within(rows()[70]).getByRole('link'));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ title: 'Girl 70' }), 80);
});

it('shows no reason lines until the marks are read', () => {
    render(<Harness initial="vamp" marks={null} settings={{ ...settings, ratedOnly: true }} />);
    expect(rows()).toHaveLength(2);
    expect(screen.queryByText(/Not rated/)).toBeNull();
    expect(screen.queryByText('Marked Not for me')).toBeNull();
});

it('puts rowAction next to the link, not inside it', () => {
    render(<Harness initial="carm" rowAction={(s) => <button type="button">Like {s.title}</button>} />);
    const button = screen.getByRole('button', { name: 'Like Carmilla' });
    expect(button.closest('a')).toBeNull();
    expect(button.closest('li')).toBe(rows()[0]);
});

it("notes the search feature once a mount, and not for a query that's only punctuation", async () => {
    render(<Harness />);
    await userEvent.type(input(), " -' ");
    expect(noteFeature).not.toHaveBeenCalled();
    await userEvent.clear(input());
    await userEvent.type(input(), 'ab');
    await userEvent.clear(input());
    await userEvent.type(input(), 'c');
    expect(noteFeature).toHaveBeenCalledTimes(1);
    expect(noteFeature).toHaveBeenCalledWith('search');
});

it('treats a punctuation-only query as empty', async () => {
    render(<Harness />);
    await userEvent.type(input(), " -' ");
    expect(screen.getByText('Search titles, tropes, genres and networks.')).toBeTruthy();
    expect(screen.queryByText(/No shows match/)).toBeNull();
});

it('formats years', () => {
    expect(yearsText(show('A', { year_start: 2014, year_end: 2016 }))).toBe('2014–2016');
    expect(yearsText(show('A', { year_start: 2019, on_air: true }))).toBe('2019–');
    expect(yearsText(show('A', { year_start: 2014, year_end: 2014 }))).toBe('2014');
    expect(yearsText(show('A', { year_start: 2014 }))).toBe('2014');
    expect(yearsText(show('A'))).toBe('');
});

// The empty-query list, and the modes onboarding uses.

const titles = () => rows().map((r) => r.querySelector('.lw-app-search__title')!.textContent);

it('with emptyShows and no query, shows the heading and those rows in order', () => {
    render(<Harness emptyShows={[dracula, carmilla]} emptyHeading="Shows We Love" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Shows We Love' })).toBeTruthy();
    expect(titles()).toEqual(['Dracula', 'Carmilla']);
    expect(screen.getByText('Search titles, tropes, genres and networks.')).toBeTruthy();
});

it('typing replaces the empty list with results, and clearing brings it back', async () => {
    render(<Harness emptyShows={[dracula, carmilla]} emptyHeading="Shows We Love" />);
    await userEvent.type(input(), 'zed');
    expect(screen.queryByRole('heading', { name: 'Shows We Love' })).toBeNull();
    expect(titles()).toEqual(['Zed']);
    await userEvent.clear(input());
    expect(screen.getByRole('heading', { level: 2, name: 'Shows We Love' })).toBeTruthy();
    expect(titles()).toEqual(['Dracula', 'Carmilla']);
});

it('an empty emptyShows shows only the hint', () => {
    render(<Harness emptyShows={[]} emptyHeading="Shows We Love" />);
    expect(screen.queryByRole('heading', { name: 'Shows We Love' })).toBeNull();
    expect(rows()).toHaveLength(0);
});

it('pages the empty list by 40 with Show more', async () => {
    const many = Array.from({ length: 45 }, (_, i) => show(`Many ${i}`));
    render(<Harness emptyShows={many} emptyHeading="Shows We Love" />);
    expect(rows()).toHaveLength(40);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(rows()).toHaveLength(45);
});

it('draws rowAction on empty-list rows', () => {
    render(<Harness emptyShows={[carmilla]} rowAction={(s) => <button type="button">Act {s.title}</button>} />);
    expect(screen.getByRole('button', { name: 'Act Carmilla' })).toBeTruthy();
});

it('reasons false drops the reason line and the streaming note', () => {
    const marks: Marks = { ...NO_MARKS, hidden: new Set([carmilla.id]) };
    render(<Harness initial="carm" marks={marks} availability={null} reasons={false} />);
    expect(screen.queryByText('Marked Not for me')).toBeNull();
    expect(screen.queryByText(/Streaming details aren't available/)).toBeNull();
    expect(titles()).toEqual(['Carmilla']);
});

it('rowLink false draws no link, and a row click calls onRowClick', async () => {
    const onRowClick = vi.fn();
    const onPick = vi.fn();
    render(<Harness emptyShows={[carmilla]} rowLink={false} onRowClick={onRowClick} onPick={onPick} />);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    await userEvent.click(screen.getByText('Carmilla'));
    expect(onRowClick).toHaveBeenCalledOnce();
    expect(onRowClick).toHaveBeenCalledWith(carmilla);
    expect(onPick).not.toHaveBeenCalled();
});

it('a click on the action does not call onRowClick', async () => {
    const onRowClick = vi.fn();
    render(
        <Harness
            emptyShows={[carmilla]}
            rowLink={false}
            onRowClick={onRowClick}
            rowAction={() => <button type="button">x</button>}
        />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'x' }));
    expect(onRowClick).not.toHaveBeenCalled();
});

it('Show more focuses the first added row that has a control, past rows without one', async () => {
    const many = Array.from({ length: 43 }, (_, i) => show(`Paged ${i}`));
    render(
        <Harness
            emptyShows={many}
            rowLink={false}
            onRowClick={() => {}}
            // Row 41 has no button, as a rated show in onboarding has none.
            rowAction={(s) => (s.id === many[40].id ? <span>Rated</span> : <button type="button">Act {s.title}</button>)}
        />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Act Paged 41' }));
});

it('Show more focuses the list when no added row has a control', async () => {
    const many = Array.from({ length: 41 }, (_, i) => show(`Plain ${i}`));
    render(<Harness emptyShows={many} rowLink={false} onRowClick={() => {}} rowAction={() => <span>Rated</span>} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(document.activeElement).toBe(screen.getByRole('list'));
});
