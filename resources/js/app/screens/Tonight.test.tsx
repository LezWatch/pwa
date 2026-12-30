// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, noteFeature, setHidden, setLiked, setWatched, type Settings } from '../../store';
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

function open() {
    render(
        <ReportContext.Provider value={vi.fn()}>
            <Tonight settings={settings} />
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
    expect(screen.getByRole('heading', { level: 1, name: 'Tonight' })).toBeTruthy();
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
    expect(history.state).toEqual({ from: 'tonight', title: 'Tonight', path: '/' });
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

it('lists On air this week under its days, with Also on for a show on the services', async () => {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 21, 0);
    const airing: AiringEntry[] = [
        // Precinct Nine streams on Netflix.
        { show_id: 90003, airs_at: `${localDay(now)}T05:00:00Z`, air_date: localDay(now), season: 2, episode: 5, episode_title: 'Low Tide', all_day: true },
        { show_id: 90002, airs_at: tomorrow.toISOString(), air_date: localDay(tomorrow), season: null, episode: null, episode_title: null, all_day: false },
    ];
    catalogue().airing = airing;
    open();
    const section = await screen.findByRole('region', { name: 'On air this week' });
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
    expect(history.state).toEqual({ from: 'tonight', title: 'Tonight', path: '/' });
});

it('says when nothing is airing, for an older catalogue with no airing at all', async () => {
    delete (catalogue() as Partial<Catalogue>).airing;
    open();
    expect(await screen.findByText('Nothing airing this week that we track.')).toBeTruthy();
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
    const section = await screen.findByRole('region', { name: 'On air this week' });
    // The second row, so focus isn't just landing on the first.
    const row = within(section).getAllByRole('link')[1];
    const href = row.getAttribute('href');
    await leaveAndComeBack(row);
    const again = within(await screen.findByRole('region', { name: 'On air this week' })).getAllByRole('link')[1];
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
    const rows = () => within(screen.getByRole('region', { name: 'On air this week' })).getAllByRole('link');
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
    const row = () => within(screen.getByRole('region', { name: 'On air this week' })).getByRole('link');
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
    const section = await screen.findByRole('region', { name: 'On air this week' });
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
