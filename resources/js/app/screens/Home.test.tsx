// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, getSettings, saveSettings, type Settings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { loadCatalogue, OfflineError } from '../data';
import { filterShows } from '../results/filter';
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
    return { ...store, saveSettings: vi.fn(store.saveSettings) };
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

it('ignores a saved place that is not the right shape', async () => {
    manyShows(45);
    history.replaceState({ list: { shown: 'lots', scrollY: null } }, '', '/');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<Home settings={base} />);
    await loaded();
    expect(screen.getAllByRole('article')).toHaveLength(40);
    expect(scrollTo).not.toHaveBeenCalled();
});

it('saves the death switch, and the count changes', async () => {
    render(<Home settings={base} />);
    await loaded();
    const toggle = screen.getByRole('switch', { name: 'Hide shows where a queer character dies' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(toggle);
    expect(await screen.findByText('3 shows')).toBeTruthy();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect((await getSettings()).hideQueerDeath).toBe(false);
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
    expect(summary.textContent).toContain('Hiding: High warnings');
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
    expect((await loaded()).textContent).toBe('2 shows');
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

it('has a nav with four items', async () => {
    render(<Home settings={base} />);
    await loaded();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link').length + within(nav).getAllByRole('button').length).toBe(4);
    expect(screen.getByRole('main').classList.contains('lw-app-has-nav')).toBe(true);
});
