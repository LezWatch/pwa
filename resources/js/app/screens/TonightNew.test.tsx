// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultSettings, noteFeature, setLiked, type Settings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { ReportContext } from '../errors';
import { OPEN_FILTERS_STATE } from '../results/BottomNav';
import { catalogue, show } from '../search/test-helpers';
import type { Availability, Show } from '../types';
import { TonightNew } from './TonightNew';

const data = vi.hoisted(() => ({ catalogue: null as unknown, availability: null as unknown }));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadCatalogue: vi.fn(async () => ({ data: data.catalogue, fromCache: false })),
    loadAvailability: vi.fn(async () => ({ data: data.availability, fromCache: false })),
    onDataUpdated: vi.fn(() => () => {}),
}));
vi.mock('../../store', async (orig) => ({
    ...(await orig<typeof import('../../store')>()),
    noteFeature: vi.fn(async () => {}),
}));

const settings: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: 'all' };

const wynonna = show('Wynonna Earp', { id: 1, genres: [301, 302] });
const match = (id: number, over: Partial<Show> = {}) =>
    show(`Match ${String(id).padStart(2, '0')}`, { id, genres: [301, 302], ...over });

function use(shows: Show[]) {
    data.catalogue = catalogue(shows, { genres: { 301: 'Supernatural', 302: 'Drama', 303: 'Comedy' } });
    data.availability = {
        schema_version: 1,
        generated_at: '',
        data_version: '',
        attribution: { text: '', url: '' },
        services: { netflix: { name: 'Netflix' } },
        providers: { '8': { name: 'Netflix', service: 'netflix', logo: null } },
        regions: { US: { name: 'United States', services: ['netflix'] } },
        shows: Object.fromEntries(shows.map((s) => [s.id, { US: { flatrate: [8] } }])),
    } satisfies Availability;
}

beforeEach(() => {
    closeDb();
    __resetForTests();
    vi.mocked(noteFeature).mockClear();
    use([wynonna, match(2)]);
    history.replaceState({ from: 'tonight' }, '', '/tonight/new');
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function open() {
    render(
        <ReportContext.Provider value={vi.fn()}>
            <TonightNew settings={settings} />
        </ReportContext.Provider>,
    );
}

const cards = () => [...document.querySelectorAll<HTMLAnchorElement>('[data-show-id]')];

it('lists the picks under its heading, with the count line and why each is there', async () => {
    await setLiked(1, true);
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Something new, like what I love' })).toBeTruthy();
    expect(await screen.findByText('1 show on your services, closest first. Based on 1 show you liked.')).toBeTruthy();
    expect(cards()).toHaveLength(1);
    expect(within(cards()[0]).getByText('Because you liked Wynonna Earp · Drama, Supernatural')).toBeTruthy();
    expect(within(cards()[0]).getByText('Netflix')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'This week', current: 'page' })).toBeTruthy();
});

it('shows 20, then Show more adds 20 and focuses the first added', async () => {
    use([wynonna, ...Array.from({ length: 45 }, (_, i) => match(i + 2))]);
    await setLiked(1, true);
    open();
    expect(await screen.findByText('45 shows on your services, closest first. Based on 1 show you liked.')).toBeTruthy();
    expect(cards()).toHaveLength(20);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(cards()).toHaveLength(40);
    expect(document.activeElement).toBe(cards()[20]);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(cards()).toHaveLength(45);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
});

it('says when nothing new matches, with a link to Filters', async () => {
    use([wynonna, match(2, { genres: [303] })]);
    await setLiked(1, true);
    open();
    expect(await screen.findByText('Nothing new matches what you liked with your filters.')).toBeTruthy();
    expect(screen.queryByText(/closest first/)).toBeNull();
    const filters = within(screen.getByRole('main')).getByRole('link', { name: 'Filters' });
    expect(filters.getAttribute('href')).toBe('/shows');
    await userEvent.click(filters);
    expect(location.pathname).toBe('/shows');
    expect(history.state).toEqual(OPEN_FILTERS_STATE);
});

it("with nothing liked, explains, links to Shows you've loved and lists Shows We Love", async () => {
    use([wynonna, match(2, { we_love: true }), match(3)]);
    open();
    expect(await screen.findByText("Mark a few shows you've watched as Liked, and we'll find more like them.")).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Shows We Love' })).toBeTruthy();
    expect(cards().map((c) => c.dataset.showId)).toEqual(['2']);
    expect(screen.queryByText(/Because you liked/)).toBeNull();
    const loved = screen.getByRole('link', { name: "Shows you've loved" });
    expect(loved.getAttribute('href')).toBe('/setup/4');
    await userEvent.click(loved);
    expect(location.pathname).toBe('/setup/4');
    expect(history.state).toEqual({ from: 'tonight-new' });
});

it('opens a card from tonight, and Back restores the page, scroll and focus', async () => {
    use([wynonna, ...Array.from({ length: 25 }, (_, i) => match(i + 2))]);
    await setLiked(1, true);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    const card = cards()[22];
    const id = Number(card.dataset.showId);
    window.scrollY = 321;
    const replace = vi.spyOn(history, 'replaceState');
    await userEvent.click(card);
    expect(location.pathname).toBe(`/show/${id}`);
    expect(history.state).toEqual({ from: 'tonight', title: 'Something new', path: '/tonight/new' });
    const saved = replace.mock.calls.at(-1)!;
    expect(saved[0]).toEqual({ from: 'tonight', tonightList: { shown: 40, scrollY: 321, showId: id } });

    cleanup();
    replace.mockRestore();
    history.replaceState(saved[0], '', '/tonight/new');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await vi.waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 321));
    expect(cards()).toHaveLength(25);
    expect(document.activeElement).toBe(cards()[22]);
});

it('Tonight goes back when opened from Tonight', async () => {
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    open();
    await userEvent.click(within(screen.getByRole('banner')).getByRole('link', { name: 'Back to This week' }));
    expect(back).toHaveBeenCalledOnce();
});

it('Tonight goes to / when opened any other way', async () => {
    history.replaceState(null, '', '/tonight/new');
    const back = vi.spyOn(history, 'back');
    open();
    await userEvent.click(within(screen.getByRole('banner')).getByRole('link', { name: 'Back to This week' }));
    expect(location.pathname).toBe('/');
    expect(back).not.toHaveBeenCalled();
});


it('counts Tonight use once when opened', async () => {
    open();
    expect(noteFeature).toHaveBeenCalledWith('tonight');
    await screen.findByRole('link', { name: 'This week', current: 'page' });
    expect(noteFeature).toHaveBeenCalledTimes(1);
});

it('with Rated only on, still lists unrated, unwatched shows', async () => {
    await setLiked(1, true);
    render(
        <ReportContext.Provider value={vi.fn()}>
            <TonightNew settings={{ ...settings, ratedOnly: true }} />
        </ReportContext.Provider>,
    );
    await vi.waitFor(() => expect(cards().map((c) => c.dataset.showId)).toEqual(['2']));
});
