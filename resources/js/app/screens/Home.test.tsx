// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import {
    defaultSettings,
    getSettings,
    listHidden,
    listRatings,
    listWatched,
    saveSettings,
    setHidden,
    setRating,
    setUsageCounts,
    setWatched,
    type Settings,
} from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { __usageRecordForTests } from '../../store/usage';
import { loadCatalogue, OfflineError } from '../data';
import { filterShows } from '../results/filter';
import { NOT_FOR_ME_LINK } from '../results/labels';
import { nothingMatches } from '../results/suggest';
import type { Availability, Catalogue, Show } from '../types';
import { Home } from './Home';

const update = vi.hoisted(() => ({ ready: false, reload: vi.fn() }));
vi.mock('../sw-register', () => ({ useUpdateReady: () => update }));

const data = vi.hoisted(() => ({
    catalogue: null as unknown,
    availability: null as unknown,
    fromCache: false,
    availabilityFromCache: false,
    error: null as Error | null,
    updated: null as ((route: '/api/shows' | '/api/availability') => void) | null,
}));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadCatalogue: vi.fn(async () => {
        if (data.error) throw data.error;
        return { data: data.catalogue, fromCache: data.fromCache };
    }),
    loadAvailability: vi.fn(async () => {
        if (data.error) throw data.error;
        return { data: data.availability, fromCache: data.availabilityFromCache };
    }),
    onDataUpdated: vi.fn((cb: (route: '/api/shows' | '/api/availability') => void) => {
        data.updated = cb;
        return () => {
            data.updated = null;
        };
    }),
}));

// The real store, with a way to hold one save open.
vi.mock('../../store', async (orig) => {
    const store = await orig<typeof import('../../store')>();
    return {
        ...store,
        saveSettings: vi.fn(store.saveSettings),
        listWatched: vi.fn(store.listWatched),
        listRatings: vi.fn(store.listRatings),
        listHidden: vi.fn(store.listHidden),
    };
});

const base: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: ['netflix'] };

beforeEach(async () => {
    closeDb();
    __resetForTests();
    data.catalogue = structuredClone(catalogueFixture);
    data.availability = structuredClone(availabilityFixture);
    data.fromCache = false;
    data.availabilityFromCache = false;
    data.error = null;
    history.replaceState(null, '', '/');
    await saveSettings(base);
    vi.mocked(saveSettings).mockClear();
    vi.mocked(loadCatalogue).mockClear();
    vi.mocked(listWatched).mockClear();
    vi.mocked(listRatings).mockClear();
});

afterEach(() => {
    cleanup();
    update.ready = false;
    update.reload.mockReset();
    vi.restoreAllMocks();
});

const loaded = () => screen.findByText(/^\d+ shows?$/);
const cards = () => screen.getAllByRole('article').map((a) => a.querySelector('h2, h3, header')?.textContent ?? a.textContent);
const dialog = () => screen.queryByRole('dialog');

/** The Hiding line's button, which opens and closes the three switches. */
const hidingBtn = () => screen.getByRole('button', { name: /^Hiding:/ });
async function openHiding() {
    await userEvent.click(hidingBtn());
}

async function openSheet(name = 'Filters') {
    const group = screen.getByRole('group', { name: 'Active filters' });
    await userEvent.click(within(group).getByRole('button', { name }));
    return screen.getByRole('dialog');
}

it('says nothing about updates when none is waiting', async () => {
    render(<Home settings={base} />);
    await loaded();
    expect(screen.queryByText(/A new version is ready/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
});

it('offers a reload when a new version is ready', async () => {
    update.ready = true;
    render(<Home settings={base} />);
    await loaded();

    expect(screen.getByText(/A new version is ready\./)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(update.reload).toHaveBeenCalledTimes(1);
});

it('shows the header, the count and the cards in sort order', async () => {
    render(<Home settings={base} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Your Shows' })).toBeTruthy();
    const count = await loaded();
    expect(count.textContent).toBe('2 shows');
    expect(count.getAttribute('aria-live')).toBe('polite');
    expect(screen.getByText('United States · Netflix')).toBeTruthy();
    const titles = cards();
    expect(titles).toHaveLength(2);
    expect(titles[0]).toContain('Precinct Nine');
    expect(titles[1]).toContain('Harbor Street');
    expect(screen.queryByText('Showing the last saved list.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
});

it('notes when the list came from the cache', async () => {
    data.fromCache = true;
    render(<Home settings={base} />);
    await loaded();
    expect(screen.getByText('Showing the last saved list.')).toBeTruthy();
});

it('shows 40 cards, then the rest with Show more', async () => {
    const c = structuredClone(catalogueFixture) as unknown as Catalogue;
    const a = structuredClone(availabilityFixture) as unknown as Availability;
    const template = c.shows.find((s) => s.title === 'Harbor Street') as Show;
    for (let i = 1; i <= 45; i++) {
        const id = 80000 + i;
        c.shows.push({ ...template, id, slug: `extra-${i}`, title: `Extra ${i}`, lwtv_score: 50 });
        a.shows[id] = { US: { flatrate: [8] } };
    }
    data.catalogue = c;
    data.availability = a;
    render(<Home settings={base} />);
    expect((await loaded()).textContent).toBe('47 shows');
    expect(screen.getAllByRole('article')).toHaveLength(40);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    const all = screen.getAllByRole('article');
    expect(all).toHaveLength(47);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    // The button is gone, so focus moves to the link of the first card it added.
    expect(document.activeElement).toBe(all[40].closest('a'));
});

function manyShows(n: number) {
    const c = structuredClone(catalogueFixture) as unknown as Catalogue;
    const a = structuredClone(availabilityFixture) as unknown as Availability;
    const template = c.shows.find((s) => s.title === 'Harbor Street') as Show;
    for (let i = 1; i <= n; i++) {
        const id = 80000 + i;
        c.shows.push({ ...template, id, slug: `extra-${i}`, title: `Extra ${i}`, lwtv_score: 50 });
        a.shows[id] = { US: { flatrate: [8] } };
    }
    data.catalogue = c;
    data.availability = a;
}

it('each card is a link to its show', async () => {
    render(<Home settings={base} />);
    await loaded();
    const link = screen.getByRole('link', { name: /^Harbor Street/ });
    expect(link.getAttribute('href')).toBe('/show/90004');
});

it('opening a show keeps how far down the list was, in the list entry', async () => {
    manyShows(45);
    render(<Home settings={base} />);
    await loaded();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    window.scrollY = 1234;
    const back = history.length;
    await userEvent.click(screen.getByRole('link', { name: /^Extra 42/ }));
    expect(location.pathname).toBe('/show/80042');
    expect(history.length).toBe(back + 1);
    history.back();
    await vi.waitFor(() => expect(location.pathname).toBe('/'));
    expect(history.state).toEqual({ list: { shown: 80, scrollY: 1234, showId: 80042 } });
});

it('coming back to the list restores Show more, the scroll and focus on the opened card', async () => {
    manyShows(45);
    history.replaceState({ list: { shown: 80, scrollY: 900, showId: 80042 } }, '', '/');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<Home settings={base} />);
    await loaded();
    expect(screen.getAllByRole('article')).toHaveLength(47);
    expect(scrollTo).toHaveBeenCalledWith(0, 900);
    expect(document.activeElement).toBe(screen.getByRole('link', { name: /^Extra 42/ }));
    // Spent once used, so a reload starts at the top.
    expect(history.state).toBeNull();
});

it('a saved place for a show no longer listed still restores the rest', async () => {
    manyShows(45);
    history.replaceState({ list: { shown: 80, scrollY: 900, showId: 1 } }, '', '/');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<Home settings={base} />);
    await loaded();
    expect(screen.getAllByRole('article')).toHaveLength(47);
    expect(scrollTo).toHaveBeenCalledWith(0, 900);
});

it('the search button keeps the list\'s place and opens Search from the list', async () => {
    manyShows(45);
    render(<Home settings={base} />);
    await loaded();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    window.scrollY = 700;
    const link = screen.getByRole('link', { name: 'Search shows' });
    expect(link.getAttribute('href')).toBe('/search');
    await userEvent.click(link);
    expect(location.pathname).toBe('/search');
    expect(history.state).toEqual({ from: 'list' });
    history.back();
    await vi.waitFor(() => expect(location.pathname).toBe('/'));
    expect(history.state).toEqual({ list: { shown: 80, scrollY: 700 } });
});

it('coming back from Search restores the scroll and focuses the search button', async () => {
    manyShows(45);
    history.replaceState({ list: { shown: 80, scrollY: 700 } }, '', '/');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<Home settings={base} />);
    await loaded();
    expect(screen.getAllByRole('article')).toHaveLength(47);
    expect(scrollTo).toHaveBeenCalledWith(0, 700);
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Search shows' }));
});

it('ignores a saved place that is not the right shape', async () => {
    manyShows(45);
    history.replaceState({ list: { shown: 'lots', scrollY: null } }, '', '/');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<Home settings={base} />);
    await loaded();
    expect(screen.getAllByRole('article')).toHaveLength(40);
    expect(scrollTo).not.toHaveBeenCalled();
});

it('saves the death switch from the Hiding line, and the count changes', async () => {
    render(<Home settings={base} />);
    await loaded();
    await openHiding();
    const toggle = screen.getByRole('switch', { name: 'Hide shows where a queer character dies' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(toggle);
    expect(await screen.findByText('3 shows')).toBeTruthy();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect((await getSettings()).hideQueerDeath).toBe(false);
    expect(hidingBtn().textContent).toBe('Hiding: Nothing');
});

describe('the Hiding line', () => {
    it('reads what the switches hide, closed, with no switch showing until it is tapped', async () => {
        render(<Home settings={base} />);
        await loaded();
        expect(hidingBtn().textContent).toBe('Hiding: Queer character deaths');
        expect(hidingBtn().getAttribute('aria-expanded')).toBe('false');
        expect(screen.queryByRole('switch')).toBeNull();

        await openHiding();
        expect(hidingBtn().getAttribute('aria-expanded')).toBe('true');
        const panel = document.getElementById(hidingBtn().getAttribute('aria-controls')!)!;
        expect(within(panel).getAllByRole('switch').map((s) => s.textContent)).toEqual([
            "Hide shows I've watched",
            'Hide shows I rated Meh or lowerHate, Dislike or Meh',
            'Hide shows where a queer character dies',
        ]);

        await openHiding();
        expect(hidingBtn().getAttribute('aria-expanded')).toBe('false');
        expect(screen.queryByRole('switch')).toBeNull();
    });

    it('reads Nothing when nothing is hidden', async () => {
        const plain: Settings = { ...base, hideQueerDeath: false };
        await saveSettings(plain);
        render(<Home settings={plain} />);
        await loaded();
        expect(hidingBtn().textContent).toBe('Hiding: Nothing');
    });

    it('the Hiding panel links to /settings/not-for-me when a listed show is hidden', async () => {
        await setHidden(90003, true);
        render(<Home settings={base} />);
        expect((await loaded()).textContent).toBe('1 show');
        expect(cards().join()).not.toContain('Precinct Nine');
        expect(hidingBtn().textContent).toBe('Hiding: Queer character deaths, 1 show I marked Not for me');
        await openHiding();
        const link = screen.getByRole('link', { name: NOT_FOR_ME_LINK });
        expect(link.getAttribute('href')).toBe('/settings/not-for-me');
        await userEvent.click(link);
        expect(location.pathname).toBe('/settings/not-for-me');
    });

    it('does not say Nothing before the marks are read', async () => {
        await setHidden(90003, true);
        let answer!: (ids: number[]) => void;
        vi.mocked(listHidden).mockImplementationOnce(() => new Promise<number[]>((resolve) => (answer = resolve)));
        const plain: Settings = { ...base, hideQueerDeath: false };
        await saveSettings(plain);
        render(<Home settings={plain} />);
        // The catalogue is here; the marks are not.
        await screen.findByRole('group', { name: 'Active filters' });
        expect(hidingBtn().textContent?.trim()).toBe('Hiding:');
        await act(async () => answer([90003]));
        await loaded();
        expect(hidingBtn().textContent).toBe('Hiding: 1 show I marked Not for me');
    });

    it('has no Not for me link with nothing hidden', async () => {
        render(<Home settings={base} />);
        await loaded();
        await openHiding();
        expect(screen.queryByRole('link', { name: NOT_FOR_ME_LINK })).toBeNull();
    });

    it('holds the list until the Not for me marks are read, so a hidden show never flashes by', async () => {
        let answer!: (ids: number[]) => void;
        vi.mocked(listHidden).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        render(<Home settings={base} />);
        await screen.findByText('United States · Netflix');
        expect(screen.queryByRole('article')).toBeNull();
        await act(async () => answer([90003]));
        expect((await loaded()).textContent).toBe('1 show');
    });

    it("hides shows I've watched, at once, and names them on the line", async () => {
        await setWatched(90003, true);
        render(<Home settings={base} />);
        await loaded();
        expect(cards().join()).toContain('Precinct Nine');
        await openHiding();
        await userEvent.click(screen.getByRole('switch', { name: "Hide shows I've watched" }));
        expect(await screen.findByText('1 show')).toBeTruthy();
        expect(cards().join()).not.toContain('Precinct Nine');
        expect(hidingBtn().textContent).toBe("Hiding: Shows I've watched, queer character deaths");
        expect((await getSettings()).hideWatched).toBe(true);
    });

    it('hides shows I rated Meh or lower, and keeps ones rated higher', async () => {
        await setWatched(90003, true);
        await setRating(90003, 3);
        await setWatched(90004, true);
        await setRating(90004, 4);
        render(<Home settings={base} />);
        await loaded();
        await openHiding();
        await userEvent.click(screen.getByRole('switch', { name: /^Hide shows I rated Meh or lower/ }));
        expect(await screen.findByText('1 show')).toBeTruthy();
        expect(cards().join()).toContain('Harbor Street');
        expect(cards().join()).not.toContain('Precinct Nine');
    });

    it('never shows a watched show it is set to hide, not even before the list is read', async () => {
        await setWatched(90003, true);
        const settings: Settings = { ...base, hideWatched: true };
        await saveSettings(settings);
        // Hold the device's watched list until the show list is on screen.
        let release!: () => void;
        const held = new Promise<void>((r) => (release = r));
        const real = vi.mocked(listWatched).getMockImplementation()!;
        vi.mocked(listWatched).mockImplementationOnce(async () => {
            await held;
            return real();
        });
        render(<Home settings={settings} />);
        // The list has loaded (the Hiding line is up), but no count or card shows yet.
        await screen.findByRole('button', { name: /^Hiding:/ });
        expect(screen.queryByText(/^\d+ shows?$/)).toBeNull();
        expect(screen.queryAllByRole('article')).toEqual([]);
        release();
        const count = await loaded();
        expect(count.textContent).toBe('1 show');
        expect(cards().join()).not.toContain('Precinct Nine');
    });

    it('filters on the device: hiding watched shows asks the network for nothing', async () => {
        await setWatched(90003, true);
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        render(<Home settings={base} />);
        await loaded();
        await openHiding();
        await userEvent.click(screen.getByRole('switch', { name: "Hide shows I've watched" }));
        await screen.findByText('1 show');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('offers showing watched shows again when they are all that is hidden', async () => {
        await setWatched(90003, true);
        await setWatched(90004, true);
        const settings: Settings = { ...base, hideWatched: true };
        await saveSettings(settings);
        render(<Home settings={settings} />);
        expect(await screen.findByText('0 shows')).toBeTruthy();
        await userEvent.click(await screen.findByRole('button', { name: "Show shows I've watched" }));
        expect(await screen.findByText('2 shows')).toBeTruthy();
        expect((await getSettings()).hideWatched).toBe(false);
    });
});

it('summarises the filters in words, and shows no summary when there are none', async () => {
    const plain: Settings = { ...base, hideQueerDeath: false };
    await saveSettings(plain);
    const { unmount } = render(<Home settings={plain} />);
    await loaded();
    expect(screen.queryByRole('region', { name: 'Filter summary' })).toBeNull();
    unmount();

    const settings: Settings = { ...plain, tropes: { 101: 'include' }, triggers: 'hide-high' };
    await saveSettings(settings);
    render(<Home settings={settings} />);
    await loaded();
    const summary = screen.getByRole('region', { name: 'Filter summary' });
    expect(summary.textContent).toContain('Has at least one of: Law enforcement');
    // The trigger level has its chip; the summary no longer repeats what is hidden.
    expect(summary.textContent).not.toContain('Hiding');
    expect(screen.getByRole('button', { name: 'Hiding High, open filters' })).toBeTruthy();
});

it('a chip\'s remove button drops that filter and the list updates', async () => {
    const settings: Settings = { ...base, tropes: { 101: 'include' } };
    await saveSettings(settings);
    render(<Home settings={settings} />);
    await loaded();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Law enforcement' }));
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: /Law enforcement/ })).toBeNull());
    expect((await getSettings()).tropes).toEqual({});
    expect(dialog()).toBeNull();
    expect(document.activeElement?.getAttribute('aria-live')).toBe('polite');
});

it('a chip opens the sheet, and the back gesture closes it with focus back on the chip', async () => {
    const settings: Settings = { ...base, tropes: { 101: 'include' } };
    await saveSettings(settings);
    render(<Home settings={settings} />);
    await loaded();
    const chip = screen.getByRole('button', { name: 'Law enforcement, included, open filters' });
    await userEvent.click(chip);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(history.state?.sheet).toBe('filters');

    history.back();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(location.pathname).toBe('/');
    expect(document.activeElement).toBe(chip);
});

it('makes the page behind the sheet inert while it is open, and not after it closes', async () => {
    render(<Home settings={base} />);
    await loaded();
    const header = screen.getByRole('heading', { name: 'Your Shows' });
    const nav = screen.getByRole('navigation');
    const chip = within(screen.getByRole('group', { name: 'Active filters' })).getByRole('button', { name: 'Filters' });
    expect(document.querySelector('main [inert]')).toBeNull();

    await userEvent.click(chip);
    // Header, chips, list and nav sit in one inert container; the sheet is outside it.
    for (const el of [header, chip, nav, screen.getByText(/^\d+ shows?$/)]) expect(el.closest('[inert]')).not.toBeNull();
    expect(dialog()!.closest('[inert]')).toBeNull();

    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(document.querySelector('main [inert]')).toBeNull();
    expect(document.activeElement).toBe(chip);
});

it('closes after Back then Forward left a stale sheet entry', async () => {
    render(<Home settings={base} />);
    await loaded();
    await openSheet();
    history.back();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    history.forward();
    await vi.waitFor(() => expect(history.state).toBeNull());

    const sheet = await openSheet();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Close filters' }));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(location.pathname).toBe('/');
    expect(history.state?.sheet).not.toBe('filters');
});

it('closes when Back lands on a stale sheet entry', async () => {
    render(<Home settings={base} />);
    await loaded();
    history.pushState({ sheet: 'filters' }, '', '/');
    const sheet = await openSheet();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Close filters' }));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(history.state).toBeNull();
    // The sheet still works after that.
    await userEvent.click(within(await openSheet()).getByRole('button', { name: 'Close filters' }));
    await vi.waitFor(() => expect(dialog()).toBeNull());
});

it('focuses the Filters chip when the opening chip is gone', async () => {
    const settings: Settings = { ...base, triggers: 'hide-high' };
    await saveSettings(settings);
    render(<Home settings={settings} />);
    await loaded();
    const sheet = await openSheet('Hiding High, open filters');
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Show all warnings' }));
    await userEvent.click(within(sheet).getByRole('button', { name: /^Show \d+ Shows?$/ }));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(screen.queryByRole('button', { name: 'Hiding High, open filters' })).toBeNull();
    const group = screen.getByRole('group', { name: 'Active filters' });
    expect(document.activeElement).toBe(within(group).getByRole('button', { name: 'Filters' }));
});

it('applying saves the draft, closes the sheet and stays on Home', async () => {
    render(<Home settings={base} />);
    await loaded();
    const sheet = await openSheet();
    await userEvent.click(within(sheet).getByRole('switch', { name: /queer character dies/ }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Show 3 Shows' }));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(await screen.findByText('3 shows')).toBeTruthy();
    expect((await getSettings()).hideQueerDeath).toBe(false);
    expect(location.pathname).toBe('/');
    expect(history.state?.sheet).not.toBe('filters');
});

it('applying without the sheet entry closes without history.back (Review Focus 1)', async () => {
    render(<Home settings={base} />);
    await loaded();
    const sheet = await openSheet();
    history.replaceState(null, '', '/');
    const back = vi.spyOn(history, 'back');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Show 2 Shows' }));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(back).not.toHaveBeenCalled();
    expect(location.pathname).toBe('/');
});

it('ignores a close while the apply is saving, then goes back once (P5a)', async () => {
    render(<Home settings={base} />);
    await loaded();
    const sheet = await openSheet();
    let release: () => void = () => {};
    const real = vi.mocked(saveSettings).getMockImplementation() as typeof saveSettings;
    vi.mocked(saveSettings).mockImplementationOnce(
        (patch) => new Promise((resolve) => (release = () => resolve(real(patch)))),
    );
    const back = vi.spyOn(history, 'back');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Show 2 Shows' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Close filters' }));
    await userEvent.keyboard('{Escape}');
    expect(back).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();

    release();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(back).toHaveBeenCalledTimes(1);
    expect(location.pathname).toBe('/');
});

it('waits for the sheet to close before reloading updated data (Review Focus 5)', async () => {
    render(<Home settings={base} />);
    await loaded();
    expect(loadCatalogue).toHaveBeenCalledTimes(1);
    const sheet = await openSheet();
    data.updated?.('/api/shows');
    await new Promise((r) => setTimeout(r, 20));
    expect(loadCatalogue).toHaveBeenCalledTimes(1);

    await userEvent.click(within(sheet).getByRole('button', { name: 'Close filters' }));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    await vi.waitFor(() => expect(loadCatalogue).toHaveBeenCalledTimes(2));
});

it('keeps the cache note while either file came from the cache', async () => {
    data.availabilityFromCache = true;
    render(<Home settings={base} />);
    await loaded();
    expect(screen.getByText('Showing the last saved list.')).toBeTruthy();
    // A fresh catalogue doesn't make the cached availability fresh.
    data.updated?.('/api/shows');
    await vi.waitFor(() => expect(loadCatalogue).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText('Showing the last saved list.')).toBeTruthy();

    data.availabilityFromCache = false;
    data.updated?.('/api/availability');
    await vi.waitFor(() => expect(screen.queryByText('Showing the last saved list.')).toBeNull());
});

it('reloads updated data at once when the sheet is closed, taking the new cache state', async () => {
    render(<Home settings={base} />);
    await loaded();
    data.fromCache = true;
    data.updated?.('/api/shows');
    expect(await screen.findByText('Showing the last saved list.')).toBeTruthy();
    expect(loadCatalogue).toHaveBeenCalledTimes(2);
});

const strict: Settings = { ...base, triggers: 'hide-any', starsOnly: true, starTiers: ['gold'], tropes: { 101: 'include' } };

it('shows B3 with the tropes text when nothing matches', async () => {
    await saveSettings(strict);
    render(<Home settings={strict} />);
    expect(await screen.findByRole('heading', { name: 'No shows match yet' })).toBeTruthy();
    expect(screen.getByText(/of your included tropes, and every other filter has to fit too/)).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();
});

it('a suggestion saves its patch', async () => {
    await saveSettings(strict);
    const empty = nothingMatches(
        catalogueFixture as unknown as Catalogue,
        availabilityFixture as unknown as Availability,
        strict,
    );
    const first = empty.suggestions.find((s) => s.kind === 'patch');
    if (first?.kind !== 'patch') throw new Error('expected a patch suggestion');
    render(<Home settings={strict} />);
    await userEvent.click(await screen.findByRole('button', { name: first.label }));
    await vi.waitFor(() => expect(saveSettings).toHaveBeenCalledWith(first.patch));
    expect(await screen.findByText(/^\d+ shows?$/)).toBeTruthy();
    const saved = await getSettings();
    for (const [k, v] of Object.entries(first.patch)) expect(saved[k as keyof Settings]).toEqual(v);
});

it('Reset all filters resets and shows the list', async () => {
    await saveSettings(strict);
    render(<Home settings={strict} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Reset all filters' }));
    // The "0 shows" line is already on screen; wait for the reset to re-render it.
    await vi.waitFor(async () => expect((await loaded()).textContent).toBe('2 shows'));
    expect((await getSettings()).tropes).toEqual({});
});

it('keeps one live count line through B3, and a suggestion moves focus to it', async () => {
    await saveSettings(strict);
    render(<Home settings={strict} />);
    await screen.findByRole('heading', { name: 'No shows match yet' });
    const count = screen.getByText('0 shows');
    expect(count.getAttribute('aria-live')).toBe('polite');
    const empty = nothingMatches(
        catalogueFixture as unknown as Catalogue,
        availabilityFixture as unknown as Availability,
        strict,
    );
    const first = empty.suggestions.find((s) => s.kind === 'patch');
    if (first?.kind !== 'patch') throw new Error('expected a patch suggestion');
    await userEvent.click(screen.getByRole('button', { name: first.label }));
    await vi.waitFor(() => expect(count.textContent).not.toBe('0 shows'));
    expect(count.isConnected).toBe(true);
    expect(document.activeElement).toBe(count);
});

it('Reset all filters moves focus to the count line', async () => {
    await saveSettings(strict);
    render(<Home settings={strict} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Reset all filters' }));
    const count = await screen.findByText('2 shows');
    expect(document.activeElement).toBe(count);
});

it('the count line stays mounted when the death switch empties the list', async () => {
    const c = structuredClone(catalogueFixture) as unknown as Catalogue;
    const a = structuredClone(availabilityFixture) as unknown as Availability;
    // Only shows where a queer character dies remain on Netflix.
    const shown = filterShows(c, a, { ...base, hideQueerDeath: false });
    const keep = new Set(shown.filter((r) => r.show.queer_death).map((r) => r.show.id));
    c.shows = c.shows.filter((s) => keep.has(s.id) || !shown.some((r) => r.show.id === s.id));
    data.catalogue = c;
    const settings: Settings = { ...base, hideQueerDeath: false };
    await saveSettings(settings);
    render(<Home settings={settings} />);
    const count = await loaded();
    expect(count.textContent).not.toBe('0 shows');
    await openHiding();
    await userEvent.click(screen.getByRole('switch', { name: 'Hide shows where a queer character dies' }));
    await vi.waitFor(() => expect(count.textContent).toBe('0 shows'));
    expect(count.isConnected).toBe(true);
    expect(count.getAttribute('aria-live')).toBe('polite');
});

it('marks the nav Filters button disabled until the list loads', async () => {
    data.error = new OfflineError();
    render(<Home settings={base} />);
    await screen.findByText(/You're offline/);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('button', { name: 'Filters' }).getAttribute('aria-disabled')).toBe('true');
    cleanup();

    data.error = null;
    render(<Home settings={base} />);
    await loaded();
    const nav2 = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav2).getByRole('button', { name: 'Filters' }).hasAttribute('aria-disabled')).toBe(false);
});

it('asks for a country when the saved region is unknown', async () => {
    const settings: Settings = { ...base, region: 'ZZ' };
    render(<Home settings={settings} />);
    expect(await screen.findByText('Choose your country to see shows.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Choose your country' }));
    expect(location.pathname).toBe('/setup/1');
});

it('shows the offline alert when nothing is cached', async () => {
    data.error = new OfflineError();
    render(<Home settings={base} />);
    expect(
        await screen.findByText("You're offline, and the show list hasn't downloaded yet. Connect once to see your shows."),
    ).toBeTruthy();
});

it('a Filters ask from Settings that met no list is dropped, not opened when the list comes later', async () => {
    data.error = new OfflineError();
    history.replaceState({ openFilters: true }, '', '/');
    render(<Home settings={base} />);
    await screen.findByText(/You're offline/);
    data.error = null;
    await act(async () => data.updated?.('/api/shows'));
    await loaded();
    expect(screen.queryByRole('dialog')).toBeNull();
});

it('replaces a leftover sheet entry on mount', async () => {
    history.replaceState({ sheet: 'filters' }, '', '/');
    render(<Home settings={base} />);
    await loaded();
    expect(history.state).toBeNull();
    expect(dialog()).toBeNull();
});

it('has a nav with five items', async () => {
    render(<Home settings={base} />);
    await loaded();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link').length + within(nav).getAllByRole('button').length).toBe(5);
    expect(screen.getByRole('main').classList.contains('lw-app-has-nav')).toBe(true);
});

describe('filter sheet sub-pages and history', () => {
    // The entry Home sits on before the sheet opens; closing the sheet must land back on it.
    const before = { mark: 'before' };
    const genres = () => screen.getByRole('button', { name: /^Genres, / });
    const tropes = () => screen.getByRole('button', { name: /^Tropes, / });
    const subTitle = (name: string) => screen.queryByRole('heading', { name, level: 2 });
    /** Resolves once `n` popstate events have fired. Set it up before the history call. */
    const popstates = (n: number) =>
        new Promise<void>((resolve) => {
            let left = n;
            const on = () => {
                if (--left > 0) return;
                window.removeEventListener('popstate', on);
                // Let Home's own popstate handler and its re-render run first.
                setTimeout(resolve, 0);
            };
            window.addEventListener('popstate', on);
        });

    async function onGenres() {
        history.replaceState(before, '', '/');
        render(<Home settings={base} />);
        await loaded();
        const sheet = await openSheet();
        const length = history.length;
        await userEvent.click(genres());
        return { sheet, length };
    }

    it('opening a sub-page pushes its own entry over the sheet', async () => {
        const { length } = await onGenres();
        expect(history.state).toEqual({ sheet: 'filters', page: 'genres' });
        expect(history.length).toBe(length + 1);
        expect(subTitle('Genres')).not.toBeNull();
    });

    it('opens Tropes the same way', async () => {
        history.replaceState(before, '', '/');
        render(<Home settings={base} />);
        await loaded();
        await openSheet();
        await userEvent.click(tropes());
        expect(history.state).toEqual({ sheet: 'filters', page: 'tropes' });
        expect(subTitle('Tropes')).not.toBeNull();
    });

    it('Back on a sub-page returns to the main page with the draft kept and focus on its button', async () => {
        await onGenres();
        await userEvent.click(screen.getByRole('radio', { name: 'Exclude Drama' }));
        history.back();
        await vi.waitFor(() => expect(subTitle('Filters')).not.toBeNull());
        expect(dialog()).not.toBeNull();
        expect(history.state).toEqual({ sheet: 'filters' });
        expect(genres().getAttribute('aria-label')).toBe('Genres, 1 excluded');
        expect(document.activeElement).toBe(genres());
    });

    it.each([
        ['the Filters button', () => userEvent.click(within(dialog()!).getByRole('button', { name: 'Filters' }))],
        ['Escape', () => userEvent.keyboard('{Escape}')],
    ])('%s on a sub-page goes back a page, like Back', async (_, act) => {
        await onGenres();
        await userEvent.click(screen.getByRole('radio', { name: 'Exclude Drama' }));
        await act();
        expect(subTitle('Filters')).not.toBeNull();
        await vi.waitFor(() => expect(history.state).toEqual({ sheet: 'filters' }));
        expect(genres().getAttribute('aria-label')).toBe('Genres, 1 excluded');
        expect(document.activeElement).toBe(genres());
        // Back from the main page now closes the sheet, as before.
        history.back();
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(history.state).toEqual(before);
    });

    it('a double tap on Filters goes back one page only', async () => {
        await onGenres();
        const back = within(dialog()!).getByRole('button', { name: 'Filters' });
        await userEvent.dblClick(back);
        await vi.waitFor(() => expect(history.state).toEqual({ sheet: 'filters' }));
        expect(dialog()).not.toBeNull();
    });

    const grip = () => dialog()!.querySelector<HTMLElement>('.lw-app-filters__grip')!;
    it.each([
        ['the close button', () => userEvent.click(within(dialog()!).getByRole('button', { name: 'Close filters' }))],
        ['a tap outside', () => userEvent.click(dialog()!)],
        [
            'dragging the handle',
            async () => {
                fireEvent.pointerDown(grip(), { pointerId: 1, clientY: 100, isPrimary: true });
                fireEvent.pointerMove(grip(), { pointerId: 1, clientY: 220 });
                fireEvent.pointerUp(grip(), { pointerId: 1, clientY: 220 });
            },
        ],
    ])('%s on a sub-page closes the sheet, discards the draft and pops both entries', async (_, act) => {
        await onGenres();
        const chip = within(screen.getByRole('group', { name: 'Active filters' })).getByRole('button', { name: 'Filters' });
        await userEvent.click(screen.getByRole('radio', { name: 'Exclude Drama' }));
        await act();
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(history.state).toEqual(before);
        expect(document.activeElement).toBe(chip);
        expect((await getSettings()).genres).toEqual({});
        expect(vi.mocked(saveSettings)).not.toHaveBeenCalled();
        // Back afterwards leaves Home's entry, it doesn't reopen the sheet.
        history.back();
        await new Promise((r) => setTimeout(r, 20));
        expect(dialog()).toBeNull();
    });

    it('Show N Shows on a sub-page saves the whole draft, closes and pops both entries', async () => {
        await onGenres();
        await userEvent.click(screen.getByRole('radio', { name: 'Exclude Drama' }));
        await userEvent.click(within(dialog()!).getByRole('button', { name: 'Show 1 Show' }));
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(history.state).toEqual(before);
        expect((await getSettings()).genres).toEqual({ 301: 'exclude' });
        expect(location.pathname).toBe('/');
    });

    it('holds data updates while a sub-page is open', async () => {
        await onGenres();
        expect(loadCatalogue).toHaveBeenCalledTimes(1);
        data.updated?.('/api/shows');
        await new Promise((r) => setTimeout(r, 20));
        expect(loadCatalogue).toHaveBeenCalledTimes(1);
        // Still held after going back to the main page.
        await userEvent.click(within(dialog()!).getByRole('button', { name: 'Filters' }));
        await new Promise((r) => setTimeout(r, 20));
        expect(loadCatalogue).toHaveBeenCalledTimes(1);
        await userEvent.click(within(dialog()!).getByRole('button', { name: 'Close filters' }));
        await vi.waitFor(() => expect(dialog()).toBeNull());
        await vi.waitFor(() => expect(loadCatalogue).toHaveBeenCalledTimes(2));
    });

    it('a reload on a sub-page leaves neither entry behind', async () => {
        history.replaceState(before, '', '/');
        history.pushState({ sheet: 'filters' }, '', '/');
        history.pushState({ sheet: 'filters', page: 'tropes' }, '', '/');
        render(<Home settings={base} />);
        await loaded();
        await vi.waitFor(() => expect(history.state).toBeNull());
        expect(dialog()).toBeNull();
        // One Back from here reaches the entry before the sheet.
        history.back();
        await vi.waitFor(() => expect(history.state).toEqual(before));
        expect(dialog()).toBeNull();
    });

    it('Forward after closing from a sub-page never reopens the sheet or a sub-page', async () => {
        await onGenres();
        await userEvent.click(within(dialog()!).getByRole('button', { name: 'Close filters' }));
        await vi.waitFor(() => expect(dialog()).toBeNull());
        history.forward();
        await vi.waitFor(() => expect(history.state).toBeNull());
        history.forward();
        await new Promise((r) => setTimeout(r, 20));
        expect(history.state).toBeNull();
        expect(dialog()).toBeNull();
        // The sheet still works after that, with both its pages.
        await openSheet();
        await userEvent.click(genres());
        await userEvent.click(within(dialog()!).getByRole('button', { name: 'Close filters' }));
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(history.state?.sheet).not.toBe('filters');
    });

    it('Forward onto a sub-page entry from the main page stays on the main page', async () => {
        await onGenres();
        history.back();
        await vi.waitFor(() => expect(subTitle('Filters')).not.toBeNull());
        // Forward lands on the sub-page entry, then Home steps back off it: two popstates.
        // Waiting on the state alone passes before Forward has even landed.
        const settled = popstates(2);
        history.forward();
        await settled;
        expect(history.state).toEqual({ sheet: 'filters' });
        await vi.waitFor(() => expect(subTitle('Filters')).not.toBeNull());
        expect(subTitle('Genres')).toBeNull();
        // And the sheet still closes cleanly.
        await userEvent.click(within(dialog()!).getByRole('button', { name: 'Close filters' }));
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(history.state).toEqual(before);
    });

    it('Back twice from a sub-page closes the sheet, as on the main page', async () => {
        await onGenres();
        history.back();
        await vi.waitFor(() => expect(subTitle('Filters')).not.toBeNull());
        history.back();
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(history.state).toEqual(before);
    });
});

describe('watched marks', () => {
    // With Netflix, the list is Precinct Nine (90003) then Harbor Street (90004).
    const card = (title: string) => screen.getByRole('heading', { level: 3, name: new RegExp(title) }).closest('article')!;

    it('puts a named green check on a watched show, and none on the rest', async () => {
        await setWatched(90003, true);
        render(<Home settings={base} />);
        await loaded();
        await vi.waitFor(() => expect(within(card('Precinct Nine')).getByRole('img', { name: 'Watched' })).toBeTruthy());
        expect(within(card('Harbor Street')).queryByRole('img', { name: /^Watched/ })).toBeNull();
    });

    it('names the check "Watched and rated" on a rated show', async () => {
        await setWatched(90004, true);
        await setRating(90004, 5);
        render(<Home settings={base} />);
        await loaded();
        await vi.waitFor(() =>
            expect(within(card('Harbor Street')).getByRole('img', { name: 'Watched and rated' })).toBeTruthy(),
        );
        // One mark, not two.
        expect(card('Harbor Street').querySelectorAll('.lw-app-titlewatched')).toHaveLength(1);
    });

    it('reads the watched list and ratings once per visit, not once per card', async () => {
        await setWatched(90003, true);
        await setWatched(90004, true);
        render(<Home settings={base} />);
        await loaded();
        await vi.waitFor(() => expect(screen.getAllByRole('img', { name: 'Watched' })).toHaveLength(2));
        expect(vi.mocked(listWatched)).toHaveBeenCalledTimes(1);
        expect(vi.mocked(listRatings)).toHaveBeenCalledTimes(1);
    });

    it('coming back to the list after marking or unmarking a show shows the change', async () => {
        await setWatched(90003, true);
        const first = render(<Home settings={base} />);
        await loaded();
        await vi.waitFor(() => expect(within(card('Precinct Nine')).getByRole('img', { name: 'Watched' })).toBeTruthy());
        // Opening a show unmounts Home; Back mounts it again.
        first.unmount();
        await setWatched(90003, false);
        await setWatched(90004, true);

        render(<Home settings={base} />);
        await loaded();
        await vi.waitFor(() => expect(within(card('Harbor Street')).getByRole('img', { name: 'Watched' })).toBeTruthy());
        expect(within(card('Precinct Nine')).queryByRole('img', { name: /^Watched/ })).toBeNull();
    });
});

it('with usage counts on, a filter change is noted as the filters flag, never its value', async () => {
    await setUsageCounts(true);
    render(<Home settings={base} />);
    await loaded();
    await openHiding();
    await userEvent.click(screen.getByRole('switch', { name: 'Hide shows where a queer character dies' }));
    expect(await screen.findByText('3 shows')).toBeTruthy();

    await vi.waitFor(async () => {
        const state = await __usageRecordForTests();
        expect(Object.values(state?.used ?? {}).flat()).toEqual(['filters']);
    });
    const state = await __usageRecordForTests();
    expect(JSON.stringify(state)).not.toMatch(/death|hideQueerDeath|netflix|US/);
});

describe("only shows I've rated (#192)", () => {
    const ratedAt = async (id: number, value: 1 | 2 | 3 | 4 | 5, at: number) => {
        await setWatched(id, true);
        vi.spyOn(Date, 'now').mockReturnValue(at);
        await setRating(id, value);
        vi.mocked(Date.now).mockRestore();
    };

    it('lists every rated show, newest first, with its face, and pauses the other filters', async () => {
        // Precinct Nine streams on Netflix; the other two don't, and Quiet Coast would be hidden as Meh.
        await ratedAt(90001, 5, 1_000);
        await ratedAt(90003, 4, 3_000);
        await ratedAt(90005, 3, 2_000);
        const s = { ...base, ratedOnly: true, hideLowRated: true };
        await saveSettings(s);
        render(<Home settings={s} />);
        expect(await screen.findByText('3 shows')).toBeTruthy();
        expect(cards()).toEqual([expect.stringContaining('Precinct Nine'), expect.stringContaining('Quiet Coast'), expect.stringContaining('The Lantern Years')]);
        expect(screen.getByText(/Your other filters are paused/)).toBeTruthy();
        expect(screen.queryByRole('button', { name: /^Hiding:/ })).toBeNull();
        expect(screen.getAllByText(/^Your rating: /).map((p) => p.textContent)).toEqual([
            'Your rating: Like',
            'Your rating: Meh',
            'Your rating: Love',
        ]);
    });

    it('removing its chip brings the usual list back', async () => {
        await ratedAt(90001, 5, 1_000);
        const s = { ...base, ratedOnly: true };
        await saveSettings(s);
        render(<Home settings={s} />);
        expect(await screen.findByText('1 show')).toBeTruthy();
        await userEvent.click(screen.getByRole('button', { name: "Remove Only shows I've rated" }));
        await vi.waitFor(async () => expect((await getSettings()).ratedOnly).toBe(false));
        // The save resolves before Home re-renders with it, so wait for the list too.
        expect(await screen.findByRole('button', { name: /^Hiding:/ })).toBeTruthy();
        expect(screen.queryByText(/^Your rating: /)).toBeNull();
    });

    it('says how to rate a show when nothing is rated yet', async () => {
        const s = { ...base, ratedOnly: true };
        await saveSettings(s);
        render(<Home settings={s} />);
        expect(await screen.findByText('0 shows')).toBeTruthy();
        expect(screen.getByText(/You haven't rated any shows yet/)).toBeTruthy();
        await userEvent.click(screen.getByRole('button', { name: 'Show all your shows' }));
        await vi.waitFor(async () => expect((await getSettings()).ratedOnly).toBe(false));
        expect(await screen.findByRole('button', { name: /^Hiding:/ })).toBeTruthy();
    });

    it('lists rated shows even with no country chosen', async () => {
        await ratedAt(90002, 2, 1_000);
        const s = { ...base, region: null, ratedOnly: true };
        await saveSettings(s);
        render(<Home settings={s} />);
        expect(await screen.findByText('1 show')).toBeTruthy();
        expect(screen.queryByText('Choose your country to see shows.')).toBeNull();
    });

    it('turns on from the filter sheet, which then fixes the order to newest rating first', async () => {
        await ratedAt(90001, 5, 1_000);
        render(<Home settings={base} />);
        await loaded();
        const sheet = await openSheet();
        await userEvent.click(within(sheet).getByRole('switch', { name: /Only shows I've rated/ }));
        expect(within(sheet).getByText(/Newest rating first while/)).toBeTruthy();
        for (const radio of within(sheet).getAllByRole('radio', { name: /first|Best match/ })) expect((radio as HTMLInputElement).disabled).toBe(true);
        await userEvent.click(within(sheet).getByRole('button', { name: 'Show 1 Show' }));
        expect(await screen.findByText('Your rating: Love')).toBeTruthy();
        expect((await getSettings()).ratedOnly).toBe(true);
    });
});
