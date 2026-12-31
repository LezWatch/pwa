// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, listWatchList, noteFeature, setHidden, setLiked, setOnWatchList, setWatched, type Settings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { ReportContext } from '../errors';
import { OPEN_FILTERS_STATE } from '../results/BottomNav';
import { readMarks } from '../results/marks';
import { surprisePool } from '../tonight/picks';
import type { AiringEntry, Availability, Catalogue } from '../types';
import { Tonight } from './Tonight';

const data = vi.hoisted(() => ({
    catalogue: null as unknown,
    availability: null as unknown,
    hold: false,
    updated: null as ((route: '/api/shows' | '/api/availability') => void) | null,
}));
vi.mock('../data', async (orig) => {
    const real = await orig<typeof import('../data')>();
    return {
        ...real,
        // Through the real defaults, as the app loads it.
        loadCatalogue: vi.fn(async () => {
            if (data.hold) return new Promise(() => {});
            return { data: real.withShowDefaults(structuredClone(data.catalogue) as Catalogue), fromCache: false };
        }),
        loadAvailability: vi.fn(async () => {
            if (data.hold) return new Promise(() => {});
            return { data: data.availability, fromCache: false };
        }),
        onDataUpdated: vi.fn((cb: (route: '/api/shows' | '/api/availability') => void) => {
            data.updated = cb;
            return () => {
                data.updated = null;
            };
        }),
    };
});
vi.mock('../../store', async (orig) => ({
    ...(await orig<typeof import('../../store')>()),
    noteFeature: vi.fn(async () => {}),
    listWatchList: vi.fn((await orig<typeof import('../../store')>()).listWatchList),
}));

const settings: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: 'all' };
const catalogue = () => data.catalogue as Catalogue;

beforeEach(() => {
    closeDb();
    __resetForTests();
    data.catalogue = structuredClone(catalogueFixture);
    data.availability = structuredClone(availabilityFixture);
    data.hold = false;
    vi.mocked(noteFeature).mockClear();
    history.replaceState(null, '', '/');
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function open(s: Settings = settings) {
    render(
        <ReportContext.Provider value={vi.fn()}>
            <Tonight settings={s} />
        </ReportContext.Provider>,
    );
}

const surpriseButton = () => screen.getByRole('button', { name: /Surprise me/ });
const loaded = () => screen.findByRole('button', { name: /One pick from/ });
const card = () => document.querySelector<HTMLElement>('.lw-app-tonight__surprise');
const pickTitle = () => within(card()!).getByRole('heading', { level: 3 }).textContent;
const poolSize = async () => surprisePool(catalogue(), data.availability as Availability, settings, await readMarks()).length;

it('shows the three choices with no counts and Surprise me disabled while loading', () => {
    data.hold = true;
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'This week' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'What are you in the mood for?' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Something new, like what I love' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'A comfort rewatch' })).toBeTruthy();
    const surprise = surpriseButton() as HTMLButtonElement;
    expect(surprise.disabled).toBe(true);
    expect(surprise.textContent).toContain('Loading…');
});

it('names the region and services in the header, as the Shows list does', async () => {
    open();
    expect(await screen.findByText('United States · All services')).toBeTruthy();
});

it('links Something new with a count of liked shows', async () => {
    await setLiked(90004, true);
    await setLiked(90005, true);
    open();
    const link = await screen.findByRole('link', { name: /Based on 2 shows you liked/ });
    expect(link.getAttribute('href')).toBe('/tonight/new');
    expect(link.textContent).toContain('Something new, like what I love');
});

it('asks for likes when nothing is liked, and says rewatches will show up', async () => {
    open();
    expect(await screen.findByRole('link', { name: /Like a few shows to get picks/ })).toBeTruthy();
    const rewatch = screen.getByRole('link', { name: /Shows you watch and like will show up here/ });
    expect(rewatch.getAttribute('href')).toBe('/tonight/rewatch');
});

it('counts comfort rewatches', async () => {
    // Harbor Street ended in 2021 and Quiet Coast in 2020; Diamond Girls is still on, with 2 seasons.
    for (const id of [90004, 90005, 90002]) await setLiked(id, true);
    open();
    const link = await screen.findByRole('link', { name: /2 finished or long-running favourites/ });
    expect(link.getAttribute('href')).toBe('/tonight/rewatch');
});

it('counts the Surprise pool', async () => {
    open();
    await loaded();
    const n = await poolSize();
    expect(n).toBeGreaterThan(1);
    expect(surpriseButton().textContent).toContain(`One pick from ${n} shows on your services`);
});

it('opens a Surprise card, picks again with Try another, and closes on a second tap', async () => {
    open();
    await loaded();
    const button = surpriseButton();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-controls')).toBe(card()!.id);
    expect(card()!.id).toBeTruthy();
    const first = pickTitle();
    expect(first).toBeTruthy();
    expect(within(card()!).getByRole('link', { name: 'See the show' })).toBeTruthy();
    await userEvent.click(within(card()!).getByRole('button', { name: 'Try another' }));
    expect(pickTitle()).not.toBe(first);
    await userEvent.click(button);
    expect(card()).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
});

it('keeps the same show with a pool of one', async () => {
    for (const show of catalogue().shows) if (show.id !== 90004) await setWatched(show.id, true);
    open();
    await screen.findByRole('button', { name: /One pick from 1 show on your services/ });
    await userEvent.click(surpriseButton());
    expect(pickTitle()).toBe('Harbor Street');
    await userEvent.click(within(card()!).getByRole('button', { name: 'Try another' }));
    expect(pickTitle()).toBe('Harbor Street');
    expect(within(card()!).getByText("It's the only show on your services that matches.")).toBeTruthy();
});

it('says nothing about the only show when the pool has more', async () => {
    open();
    await loaded();
    await userEvent.click(surpriseButton());
    expect(within(card()!).queryByText("It's the only show on your services that matches.")).toBeNull();
});

it('says so with an empty pool, and links to Filters', async () => {
    for (const show of catalogue().shows) await setWatched(show.id, true);
    open();
    await loaded();
    await userEvent.click(surpriseButton());
    expect(within(card()!).getByText('Nothing on your services matches your filters.')).toBeTruthy();
    const filters = within(card()!).getByRole('link', { name: 'Filters' });
    expect(filters.getAttribute('href')).toBe('/shows');
    await userEvent.click(filters);
    expect(location.pathname).toBe('/shows');
    expect(history.state).toEqual(OPEN_FILTERS_STATE);
});

it('opens the pick from tonight, and Back brings the same card without repeats', async () => {
    history.replaceState({ from: 'tonight' }, '', '/');
    open();
    await loaded();
    await userEvent.click(surpriseButton());
    const first = pickTitle();
    const id = catalogue().shows.find((s) => s.title === first)!.id;
    window.scrollY = 240;
    const replace = vi.spyOn(history, 'replaceState');
    await userEvent.click(within(card()!).getByRole('link', { name: 'See the show' }));
    expect(location.pathname).toBe(`/show/${id}`);
    expect(history.state).toEqual({ from: 'tonight', title: 'This week', path: '/' });
    const saved = replace.mock.calls.at(-1)!;
    expect(saved[0]).toEqual({ from: 'tonight', tonight: { surprise: { id, shown: [id] }, scrollY: 240, opener: 'see' } });
    expect(saved[2]).toBe('/');

    // Back: Tonight's own entry, remounted.
    cleanup();
    replace.mockRestore();
    history.replaceState(saved[0], '', '/');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    expect(surpriseButton().getAttribute('aria-expanded')).toBe('true');
    expect(pickTitle()).toBe(first);
    expect(scrollTo).toHaveBeenCalledWith(0, 240);
    const seen = [first];
    const n = await poolSize();
    for (let i = 1; i < n; i++) {
        await userEvent.click(within(card()!).getByRole('button', { name: 'Try another' }));
        expect(seen).not.toContain(pickTitle());
        seen.push(pickTitle());
    }
});

it('picks again when a refresh refills an emptied pool', async () => {
    open();
    await loaded();
    await userEvent.click(surpriseButton());
    expect(pickTitle()).toBeTruthy();
    const full = data.catalogue;
    data.catalogue = { ...catalogue(), shows: [] };
    await act(async () => data.updated!('/api/shows'));
    expect(await within(card()!).findByText('Nothing on your services matches your filters.')).toBeTruthy();
    data.catalogue = full;
    await act(async () => data.updated!('/api/shows'));
    await vi.waitFor(() => expect(within(card()!).getByRole('link', { name: 'See the show' })).toBeTruthy());
    expect(pickTitle()).toBeTruthy();
});

it('focuses See the show when a restored pick has left the pool', async () => {
    history.replaceState({ tonight: { surprise: { id: 123456, shown: [123456] }, scrollY: 0 } }, '', '/');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    const see = await within(card()!).findByRole('link', { name: 'See the show' });
    await vi.waitFor(() => expect(document.activeElement).toBe(see));
});

it('starts with the card closed on a fresh visit', async () => {
    history.replaceState({ from: 'tonight' }, '', '/');
    open();
    await loaded();
    expect(card()).toBeNull();
});

it('never picks a Not for me show', async () => {
    await setHidden(90003, true);
    open();
    await loaded();
    await userEvent.click(surpriseButton());
    for (let i = 0; i < 20; i++) {
        expect(pickTitle()).not.toBe('Precinct Nine');
        await userEvent.click(within(card()!).getByRole('button', { name: 'Try another' }));
    }
    expect(pickTitle()).not.toBe('Precinct Nine');
});

it('links Browse all shows to the Shows list', async () => {
    open();
    const browse = screen.getByRole('link', { name: 'Browse all shows' });
    expect(browse.getAttribute('href')).toBe('/shows');
    await userEvent.click(browse);
    expect(location.pathname).toBe('/shows');
});

it('opens a choice with from tonight', async () => {
    open();
    await loaded();
    await userEvent.click(screen.getByRole('link', { name: /A comfort rewatch/ }));
    expect(location.pathname).toBe('/tonight/rewatch');
    expect(history.state).toEqual({ from: 'tonight' });
});

it('counts Tonight use on the first Surprise me tap only', async () => {
    open();
    await loaded();
    expect(noteFeature).not.toHaveBeenCalled();
    await userEvent.click(surpriseButton());
    expect(noteFeature).toHaveBeenCalledWith('tonight');
    await userEvent.click(within(card()!).getByRole('button', { name: 'Try another' }));
    await userEvent.click(surpriseButton());
    await userEvent.click(surpriseButton());
    expect(noteFeature).toHaveBeenCalledTimes(1);
});

it('does not count a card restored by Back, or closing it', async () => {
    history.replaceState({ tonight: { surprise: { id: 90004, shown: [90004] }, scrollY: 0 } }, '', '/');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    await userEvent.click(surpriseButton());
    expect(card()).toBeNull();
    expect(noteFeature).not.toHaveBeenCalled();
});

const localDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

it('lists Other shows under their days, with Also on for a show on the services', async () => {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 21, 0);
    const airing: AiringEntry[] = [
        // Precinct Nine streams on Netflix.
        { show_id: 90003, airs_at: `${localDay(now)}T05:00:00Z`, air_date: localDay(now), season: 2, episode: 5, episode_title: 'Low Tide', all_day: true },
        { show_id: 90002, airs_at: tomorrow.toISOString(), air_date: localDay(tomorrow), season: null, episode: null, episode_title: null, all_day: false },
    ];
    catalogue().airing = airing;
    open();
    const section = await screen.findByRole('region', { name: 'Other shows on your services' });
    const days = within(section).getAllByRole('heading', { level: 3 });
    expect(days).toHaveLength(2);
    expect(days[0].textContent).toMatch(/^Tonight · /);
    expect(days[1].textContent).not.toMatch(/^Tonight/);

    const rows = within(section).getAllByRole('link');
    expect(rows).toHaveLength(2);
    expect(rows[0].getAttribute('href')).toBe('/show/90003');
    expect(rows[0].textContent).toContain('All day');
    expect(rows[0].textContent).toContain('Precinct Nine');
    expect(rows[0].textContent).toContain('S2 E5');
    expect(rows[0].textContent).toContain('Low Tide');
    expect(rows[0].textContent).toContain('Netflix');
    expect(within(rows[0]).getByText('Also on Netflix')).toBeTruthy();
    expect(rows[1].textContent).toContain('Diamond Girls');
    expect(rows[1].textContent).toContain('New episode');
    expect(days[1].closest('.lw-app-tonight__day')!.contains(rows[1])).toBe(true);

    await userEvent.click(rows[0]);
    expect(location.pathname).toBe('/show/90003');
    expect(history.state).toEqual({ from: 'tonight', title: 'This week', path: '/' });
});

it('says when nothing else is airing, for an older catalogue with no airing at all', async () => {
    delete (catalogue() as Partial<Catalogue>).airing;
    open();
    expect(await screen.findByText('Nothing else on your services this week.')).toBeTruthy();
});

/** Leaves Tonight with a plain click, then comes Back to its entry, remounted. */
async function leaveAndComeBack(link: HTMLElement) {
    const replace = vi.spyOn(history, 'replaceState');
    await userEvent.click(link);
    const saved = replace.mock.calls.at(-1)!;
    cleanup();
    replace.mockRestore();
    history.replaceState(saved[0], '', '/');
    open();
    await loaded();
}

it('Back from an On air row focuses that row', async () => {
    const now = new Date();
    catalogue().airing = [
        { show_id: 90003, airs_at: `${localDay(now)}T05:00:00Z`, air_date: localDay(now), season: 2, episode: 5, episode_title: null, all_day: true },
        { show_id: 90002, airs_at: `${localDay(now)}T05:00:00Z`, air_date: localDay(now), season: 1, episode: 2, episode_title: null, all_day: true },
    ];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    const section = await screen.findByRole('region', { name: 'Other shows on your services' });
    // The second row, so focus isn't just landing on the first.
    const row = within(section).getAllByRole('link')[1];
    const href = row.getAttribute('href');
    await leaveAndComeBack(row);
    const again = within(await screen.findByRole('region', { name: 'Other shows on your services' })).getAllByRole('link')[1];
    expect(again.getAttribute('href')).toBe(href);
    await vi.waitFor(() => expect(document.activeElement).toBe(again));
});

it('Back from the second row of a show that airs twice focuses that row, not the first', async () => {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    catalogue().airing = [
        { show_id: 90003, airs_at: `${localDay(now)}T05:00:00Z`, air_date: localDay(now), season: 2, episode: 5, episode_title: null, all_day: true },
        { show_id: 90003, airs_at: `${localDay(tomorrow)}T05:00:00Z`, air_date: localDay(tomorrow), season: 2, episode: 6, episode_title: null, all_day: true },
    ];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    const rows = () => within(screen.getByRole('region', { name: 'Other shows on your services' })).getAllByRole('link');
    await vi.waitFor(() => expect(rows()).toHaveLength(2));
    await leaveAndComeBack(rows()[1]);
    await vi.waitFor(() => expect(document.activeElement).toBe(rows()[1]));
});

it('Back from an On air row focuses that row, even with the same show in the Surprise card', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const first = surprisePool(catalogue(), data.availability as Availability, settings, await readMarks())[0].show.id;
    const now = new Date();
    catalogue().airing = [
        { show_id: first, airs_at: `${localDay(now)}T05:00:00Z`, air_date: localDay(now), season: 1, episode: 3, episode_title: null, all_day: true },
    ];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    await userEvent.click(surpriseButton());
    expect(within(card()!).getByRole('link', { name: 'See the show' }).getAttribute('href')).toBe(`/show/${first}`);
    const row = () => within(screen.getByRole('region', { name: 'Other shows on your services' })).getByRole('link');
    await leaveAndComeBack(row());
    await vi.waitFor(() => expect(document.activeElement).toBe(row()));
});

it('leaving by the bottom bar keeps the screen as it is, for the browser\'s Back', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    await userEvent.click(surpriseButton());
    await leaveAndComeBack(within(card()!).getByRole('link', { name: 'See the show' }));
    expect(card()).not.toBeNull();
    // Close the card, then leave by the Shows tab rather than a link on Tonight.
    await userEvent.click(surpriseButton());
    await leaveAndComeBack(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Shows' }));
    expect(card()).toBeNull();
});

it('Back from Something new focuses its choice link', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    window.scrollY = 120;
    await leaveAndComeBack(screen.getByRole('link', { name: /Something new/ }));
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('link', { name: /Something new/ })));
    expect(scrollTo).toHaveBeenCalledWith(0, 120);
});

it('comes back as it was last left, not as it was the time before', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    await userEvent.click(surpriseButton());
    await leaveAndComeBack(within(card()!).getByRole('link', { name: 'See the show' }));
    expect(card()).not.toBeNull();
    await userEvent.click(surpriseButton());
    expect(card()).toBeNull();
    await leaveAndComeBack(screen.getByRole('link', { name: /Something new/ }));
    expect(card()).toBeNull();
    expect(surpriseButton().getAttribute('aria-expanded')).toBe('false');
});

it('with Rated only on, Surprise me still offers a pick', async () => {
    render(
        <ReportContext.Provider value={vi.fn()}>
            <Tonight settings={{ ...settings, ratedOnly: true }} />
        </ReportContext.Provider>,
    );
    await loaded();
    await userEvent.click(surpriseButton());
    expect(within(card()!).getByRole('link', { name: 'See the show' })).toBeTruthy();
    expect(pickTitle()).toBeTruthy();
});

it("moves On air's Tonight on when the screen comes back into view on a later day", async () => {
    const today = new Date();
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 12, 0);
    catalogue().airing = [
        { show_id: 90003, airs_at: `${localDay(today)}T05:00:00Z`, air_date: localDay(today), season: 2, episode: 5, episode_title: null, all_day: true },
        { show_id: 90002, airs_at: `${localDay(tomorrow)}T05:00:00Z`, air_date: localDay(tomorrow), season: 1, episode: 2, episode_title: null, all_day: true },
    ];
    open();
    const section = await screen.findByRole('region', { name: 'Other shows on your services' });
    const label = () => within(section).getAllByRole('heading', { level: 3 })[0].textContent;
    expect(label()).toMatch(/^Tonight · /);
    expect(within(section).getAllByRole('link')).toHaveLength(2);

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
        vi.setSystemTime(tomorrow);
        act(() => {
            document.dispatchEvent(new Event('visibilitychange'));
        });
        // Yesterday's row has gone, and the new Tonight is tomorrow's.
        expect(within(section).getAllByRole('link')).toHaveLength(1);
        expect(label()).toMatch(/^Tonight · /);
        expect(within(section).getByRole('link').getAttribute('href')).toBe('/show/90002');
    } finally {
        vi.useRealTimers();
    }
});

const allDayToday = (show_id: number, episode = 1): AiringEntry => {
    const today = localDay(new Date());
    return { show_id, airs_at: `${today}T05:00:00Z`, air_date: today, season: 1, episode, episode_title: null, all_day: true };
};
const mine = () => screen.getByRole('region', { name: 'Your shows on air this week' });
const others = () => screen.getByRole('region', { name: 'Other shows on your services' });

it('Your shows comes first, then the mood choices, then Other shows', async () => {
    open();
    await loaded();
    const headings = screen.getAllByRole('heading').filter((h) => h.tagName === 'H1' || h.tagName === 'H2');
    expect(headings.map((h) => h.textContent)).toEqual([
        'This week',
        'Your shows on air this week',
        'What are you in the mood for?',
        'Other shows on your services',
    ]);
});

it('lists watch-listed shows in Your shows only, highlighted, and every airing', async () => {
    await setOnWatchList(90003, true);
    const tomorrow = new Date(Date.now() + 86_400_000);
    catalogue().airing = [
        allDayToday(90003),
        { ...allDayToday(90003, 2), air_date: localDay(tomorrow), airs_at: `${localDay(tomorrow)}T05:00:00Z` },
        allDayToday(90002),
    ];
    open();
    await loaded();
    await vi.waitFor(() => expect(within(mine()).getAllByRole('link')).toHaveLength(2));
    for (const row of within(mine()).getAllByRole('link')) {
        expect(row.getAttribute('href')).toBe('/show/90003');
        expect(row.classList).toContain('lw-app-tonight__row--mine');
    }
    expect(within(others()).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/show/90002']);
    expect(others().querySelector('.lw-app-tonight__row--mine')).toBeNull();
});

it('asks for watch list shows when the list is empty', async () => {
    catalogue().airing = [allDayToday(90003)];
    open();
    await loaded();
    expect(await within(mine()).findByText('Add shows to your watch list to see them here first.')).toBeTruthy();
});

it('says none of your shows air when the list has shows but none airing', async () => {
    await setOnWatchList(90001, true);
    catalogue().airing = [allDayToday(90003)];
    open();
    await loaded();
    expect(await within(mine()).findByText('None of your shows air this week.')).toBeTruthy();
    expect(within(mine()).queryByText('Add shows to your watch list to see them here first.')).toBeNull();
});

it('shows no Your shows line before the device has answered', async () => {
    vi.mocked(listWatchList).mockImplementationOnce(() => new Promise(() => {}));
    catalogue().airing = [allDayToday(90003)];
    open();
    // The catalogue has loaded: Other shows is listed, but the marks are still being read.
    await vi.waitFor(() => expect(within(others()).getAllByRole('link')).toHaveLength(1));
    expect(within(mine()).queryByText(/watch list|None of your shows/)).toBeNull();
    expect(mine().querySelector('.lw-app-tonight__none')).toBeNull();
});

it('leaves Not for me shows out of both lists', async () => {
    await setHidden(90003, true);
    catalogue().airing = [allDayToday(90003), allDayToday(90002)];
    open();
    await loaded();
    await vi.waitFor(() => expect(within(others()).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/show/90002']));
    expect(within(mine()).queryAllByRole('link')).toHaveLength(0);
});

it('keeps a station show off your services in Other shows, and drops one with neither', async () => {
    // In Britain only Precinct Nine streams. Diamond Girls still has its station, as 9-1-1 has ABC.
    const noStation = catalogue().shows.find((s) => s.id === 90004)!;
    noStation.stations = [];
    catalogue().airing = [allDayToday(90002), allDayToday(90004)];
    open({ ...settings, region: 'GB' });
    await screen.findByRole('button', { name: /One pick from/ });
    await vi.waitFor(() => expect(within(others()).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/show/90002']));
});

it('says when nothing else is on your services', async () => {
    await setOnWatchList(90003, true);
    catalogue().airing = [allDayToday(90003)];
    open();
    await loaded();
    expect(await within(others()).findByText('Nothing else on your services this week.')).toBeTruthy();
});

const tomorrowOnly = (show_id: number): AiringEntry => {
    const now = new Date();
    const day = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0));
    return { show_id, airs_at: `${day}T05:00:00Z`, air_date: day, season: 1, episode: 1, episode_title: null, all_day: true };
};

it('starts Other shows at Tonight, with Nothing new on tonight, when its rows are all later in the week', async () => {
    catalogue().airing = [tomorrowOnly(90002)];
    open();
    await loaded();
    await vi.waitFor(() => expect(within(others()).getAllByRole('link')).toHaveLength(1));
    const days = within(others()).getAllByRole('heading', { level: 3 });
    expect(days.map((d) => /^Tonight · /.test(d.textContent ?? ''))).toEqual([true, false]);
    expect(within(others()).getByText('Nothing new on tonight.')).toBeTruthy();
    expect(within(others()).queryByText('Nothing else on your services this week.')).toBeNull();
});

it('has no Tonight line in Other shows when the section is empty all week, nor ever in Your shows', async () => {
    await setOnWatchList(90003, true);
    catalogue().airing = [tomorrowOnly(90003)];
    open();
    await loaded();
    await vi.waitFor(() => expect(within(mine()).getAllByRole('link')).toHaveLength(1));
    // Your shows is unchanged: it starts at tomorrow.
    expect(within(mine()).getAllByRole('heading', { level: 3 }).map((d) => d.textContent?.startsWith('Tonight'))).toEqual([false]);
    expect(within(others()).getByText('Nothing else on your services this week.')).toBeTruthy();
    expect(screen.queryByText('Nothing new on tonight.')).toBeNull();
});

it('lists today in Other shows with no Nothing new line when something airs tonight', async () => {
    catalogue().airing = [allDayToday(90002), tomorrowOnly(90003)];
    open();
    await loaded();
    await vi.waitFor(() => expect(within(others()).getAllByRole('link')).toHaveLength(2));
    expect(within(others()).getAllByRole('heading', { level: 3 })[0].textContent).toMatch(/^Tonight · /);
    expect(screen.queryByText('Nothing new on tonight.')).toBeNull();
});

it('back restores focus to a Your shows row', async () => {
    await setOnWatchList(90003, true);
    await setOnWatchList(90002, true);
    // The same shows' second rows sit at the same index in Other shows, to catch a mix-up.
    catalogue().airing = [allDayToday(90002), allDayToday(90003), allDayToday(90004), allDayToday(90005)];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    await loaded();
    await vi.waitFor(() => expect(within(mine()).getAllByRole('link')).toHaveLength(2));
    const row = within(mine()).getAllByRole('link')[1];
    expect(row.getAttribute('data-opener')).toMatch(/^mine:\d{4}-\d{2}-\d{2}:1$/);
    await leaveAndComeBack(row);
    await vi.waitFor(() => expect(within(mine()).getAllByRole('link')).toHaveLength(2));
    await vi.waitFor(() => expect(document.activeElement).toBe(within(mine()).getAllByRole('link')[1]));
});

const rateIt = (region: HTMLElement) => within(region).getByRole('link', { name: /^Rate it/ });

it('Rate it on a liked unrated show opens it to rate, from This week', async () => {
    await setLiked(90002, true);
    catalogue().airing = [allDayToday(90003), allDayToday(90002)];
    open();
    await loaded();
    await vi.waitFor(() => expect(within(others()).getAllByRole('link', { name: /^Rate it/ })).toHaveLength(1));
    const rate = rateIt(others());
    expect(rate.getAttribute('data-opener')).toMatch(/^air:\d{4}-\d{2}-\d{2}:\d+:rate$/);
    await userEvent.click(rate);
    expect(location.pathname).toBe('/show/90002');
    expect(history.state).toEqual({ from: 'tonight', title: 'This week', path: '/', rate: true });
});

it('Back from Rate it focuses the same Rate it link, in Other shows and in Your shows', async () => {
    await setLiked(90002, true);
    await setLiked(90003, true);
    await setOnWatchList(90003, true);
    catalogue().airing = [allDayToday(90003), allDayToday(90002)];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    for (const region of [others, mine]) {
        open();
        await loaded();
        await vi.waitFor(() => expect(within(region()).getAllByRole('link', { name: /^Rate it/ })).toHaveLength(1));
        const opener = rateIt(region()).getAttribute('data-opener');
        await leaveAndComeBack(rateIt(region()));
        await vi.waitFor(() => expect(within(region()).getAllByRole('link', { name: /^Rate it/ })).toHaveLength(1));
        expect(rateIt(region()).getAttribute('data-opener')).toBe(opener);
        await vi.waitFor(() => expect(document.activeElement).toBe(rateIt(region())));
        cleanup();
        history.replaceState(null, '', '/');
    }
});
