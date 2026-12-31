// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultSettings, noteFeature, setLiked, setWatched, type Settings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { ReportContext } from '../errors';
import { catalogue, show } from '../search/test-helpers';
import type { Availability, Show } from '../types';
import { TonightRewatch } from './TonightRewatch';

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

/** `streaming` ids are on Netflix; the rest are on nothing. */
function use(shows: Show[], streaming: number[] = shows.map((s) => s.id)) {
    data.catalogue = catalogue(shows);
    data.availability = {
        schema_version: 1,
        generated_at: '',
        data_version: '',
        attribution: { text: '', url: '' },
        services: { netflix: { name: 'Netflix' } },
        providers: { '8': { name: 'Netflix', service: 'netflix', logo: null } },
        regions: { US: { name: 'United States', services: ['netflix'] } },
        shows: Object.fromEntries(streaming.map((id) => [id, { US: { flatrate: [8] } }])),
    } satisfies Availability;
}

async function favourite(...ids: number[]) {
    for (const id of ids) {
        await setWatched(id, true);
        await setLiked(id, true);
    }
}

beforeEach(() => {
    closeDb();
    __resetForTests();
    vi.mocked(noteFeature).mockClear();
    use([]);
    history.replaceState({ from: 'tonight' }, '', '/tonight/rewatch');
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function open() {
    render(
        <ReportContext.Provider value={vi.fn()}>
            <TonightRewatch settings={settings} />
        </ReportContext.Provider>,
    );
}

const cards = () => [...document.querySelectorAll<HTMLAnchorElement>('[data-show-id]')];
const card = (title: string) => screen.getByRole('link', { name: new RegExp(`^${title}`) });

it('gives each card a status line in place of its meta line, and its service', async () => {
    use(
        [
            show('Over', { id: 1, year_start: 2018, year_end: 2021, seasons: 4 }),
            show('Running', { id: 2, year_start: 2004, on_air: true, seasons: 22 }),
        ],
        [1],
    );
    await favourite(1, 2);
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'A comfort rewatch' })).toBeTruthy();
    await vi.waitFor(() => expect(cards()).toHaveLength(2));
    expect(within(card('Over')).getByText('Ended 2021 · 4 seasons')).toBeTruthy();
    expect(within(card('Over')).getByText('Netflix')).toBeTruthy();
    expect(within(card('Over')).queryByText(/2018/)).toBeNull();
    expect(within(card('Running')).getByText('Still on · 22 seasons')).toBeTruthy();
    expect(within(card('Running')).getByText('Not on your services')).toBeTruthy();
    expect(within(card('Running')).queryByText('on-air')).toBeNull();
});

it('is not paged', async () => {
    const shows = Array.from({ length: 30 }, (_, i) => show(`Show ${i}`, { id: i + 1, year_end: 2020, seasons: 1 }));
    use(shows);
    await favourite(...shows.map((s) => s.id));
    open();
    await vi.waitFor(() => expect(cards()).toHaveLength(30));
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
});

it('explains when there are none, and links to all shows', async () => {
    use([show('Unwatched', { id: 1, year_end: 2020 })]);
    open();
    expect(
        await screen.findByText("Shows you've watched and liked show up here once they've ended or have 10 seasons or more."),
    ).toBeTruthy();
    const browse = screen.getByRole('link', { name: 'Browse all shows' });
    expect(browse.getAttribute('href')).toBe('/shows');
    await userEvent.click(browse);
    expect(location.pathname).toBe('/shows');
});

it('opens a card from tonight and keeps its place', async () => {
    use([show('Over', { id: 1, year_end: 2021, seasons: 4 })]);
    await favourite(1);
    open();
    await vi.waitFor(() => expect(cards()).toHaveLength(1));
    window.scrollY = 50;
    const replace = vi.spyOn(history, 'replaceState');
    await userEvent.click(cards()[0]);
    expect(location.pathname).toBe('/show/1');
    expect(history.state).toEqual({ from: 'tonight', title: 'A comfort rewatch', path: '/tonight/rewatch' });
    const saved = replace.mock.calls.at(-1)!;
    expect(saved[0]).toEqual({ from: 'tonight', tonightList: { shown: 1, scrollY: 50, showId: 1 } });

    cleanup();
    replace.mockRestore();
    history.replaceState(saved[0], '', '/tonight/rewatch');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await vi.waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 50));
    expect(document.activeElement).toBe(cards()[0]);
});

it('Tonight goes back when opened from Tonight, and to / otherwise', async () => {
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    open();
    const link = () => within(screen.getByRole('banner')).getByRole('link', { name: 'Back to This week' });
    await userEvent.click(link());
    expect(back).toHaveBeenCalledOnce();
    history.replaceState(null, '', '/tonight/rewatch');
    await userEvent.click(link());
    expect(location.pathname).toBe('/');
    expect(back).toHaveBeenCalledOnce();
});

it('counts Tonight use once when opened', async () => {
    open();
    expect(noteFeature).toHaveBeenCalledWith('tonight');
    await screen.findByRole('link', { name: 'This week', current: 'page' });
    expect(noteFeature).toHaveBeenCalledTimes(1);
});
