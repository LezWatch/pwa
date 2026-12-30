// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, type Settings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { OfflineError } from '../data';
import { ReportContext } from '../errors';
import type { Catalogue } from '../types';
import { Search } from './Search';

const data = vi.hoisted(() => ({
    catalogue: null as unknown,
    availability: null as unknown,
    catalogueError: null as Error | null,
    availabilityError: null as Error | null,
    updated: null as ((route: '/api/shows' | '/api/availability') => void) | null,
}));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadCatalogue: vi.fn(async () => {
        if (data.catalogueError) throw data.catalogueError;
        return { data: data.catalogue, fromCache: false };
    }),
    loadAvailability: vi.fn(async () => {
        if (data.availabilityError) throw data.availabilityError;
        return { data: data.availability, fromCache: false };
    }),
    onDataUpdated: vi.fn((cb: (route: '/api/shows' | '/api/availability') => void) => {
        data.updated = cb;
        return () => {
            data.updated = null;
        };
    }),
}));
vi.mock('../../store', async (orig) => ({
    ...(await orig<typeof import('../../store')>()),
    noteFeature: vi.fn(async () => {}),
}));

const settings: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: 'all' };

beforeEach(() => {
    closeDb();
    __resetForTests();
    data.catalogue = structuredClone(catalogueFixture);
    data.availability = structuredClone(availabilityFixture);
    data.catalogueError = null;
    data.availabilityError = null;
    history.replaceState({ from: 'list' }, '', '/search');
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function open() {
    const report = vi.fn();
    render(
        <ReportContext.Provider value={report}>
            <Search settings={settings} />
        </ReportContext.Provider>,
    );
    return report;
}

const box = () => screen.findByRole('searchbox', { name: 'Search shows' });

it('has a Search heading and focuses the empty box', async () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Search' })).toBeTruthy();
    const input = await box();
    await vi.waitFor(() => expect(document.activeElement).toBe(input));
});

it('shows results as you type and keeps the query in its history entry, with from', async () => {
    open();
    await userEvent.type(await box(), 'lant');
    expect(await screen.findByRole('link', { name: /The Lantern Years/ })).toBeTruthy();
    expect(history.state).toEqual({ from: 'list', search: { query: 'lant' } });
});

it('comes back with the saved query and its results, without focusing the box', async () => {
    history.replaceState({ from: 'list', search: { query: 'lant' } }, '', '/search');
    open();
    const input = (await box()) as HTMLInputElement;
    expect(input.value).toBe('lant');
    expect(await screen.findByRole('link', { name: /The Lantern Years/ })).toBeTruthy();
    expect(document.activeElement).not.toBe(input);
});

it('opens a picked show with from search, keeping the place in the results', async () => {
    history.replaceState({ from: 'list', search: { query: 'lant' } }, '', '/search');
    open();
    const link = await screen.findByRole('link', { name: /The Lantern Years/ });
    window.scrollY = 321;
    const replace = vi.spyOn(history, 'replaceState');
    await userEvent.click(link);
    expect(replace).toHaveBeenLastCalledWith(
        { from: 'list', search: { query: 'lant', shown: 40, scrollY: 321, showId: 90001 } },
        '',
        '/search',
    );
    expect(location.pathname).toBe('/show/90001');
    expect(history.state).toEqual({ from: 'search' });
});

it('Back from a show restores the scroll and focuses the opened row', async () => {
    history.replaceState({ from: 'list', search: { query: 'e', shown: 80, scrollY: 500, showId: 90004 } }, '', '/search');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    open();
    const row = await screen.findByRole('link', { name: /Harbor Street/ });
    await vi.waitFor(() => expect(document.activeElement).toBe(row));
    expect(scrollTo).toHaveBeenCalledWith(0, 500);
});

it('the back link and the Shows tab go back when the list opened search', async () => {
    open();
    await box();
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    await userEvent.click(screen.getByRole('link', { name: 'Back to your shows' }));
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const shows = within(nav).getByRole('link', { name: 'Shows' });
    expect(shows.getAttribute('aria-current')).toBe('page');
    await userEvent.click(shows);
    expect(back).toHaveBeenCalledTimes(2);
});

it('leaves a modified click on the back link to the browser', async () => {
    open();
    await box();
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const link = screen.getByRole('link', { name: 'Back to your shows' });
    for (const mod of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }]) {
        const e = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...mod });
        link.dispatchEvent(e);
        expect(e.defaultPrevented).toBe(false);
    }
    expect(back).not.toHaveBeenCalled();
    expect(location.pathname).toBe('/search');
});

it('focuses the box when the saved query is only spaces', async () => {
    history.replaceState({ from: 'list', search: { query: '   ' } }, '', '/search');
    open();
    const input = await box();
    await vi.waitFor(() => expect(document.activeElement).toBe(input));
});

it('the back link goes to the list after a direct visit', async () => {
    history.replaceState(null, '', '/search');
    open();
    await box();
    await userEvent.click(screen.getByRole('link', { name: 'Back to your shows' }));
    expect(location.pathname).toBe('/shows');
});

it('shows the offline alert when the catalogue is not there', async () => {
    data.catalogueError = new OfflineError();
    const report = open();
    expect(await screen.findByText(/You're offline, and the show list hasn't downloaded yet/)).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(report).not.toHaveBeenCalled();
});

it('still searches when availability fails, with the streaming note', async () => {
    data.availabilityError = new OfflineError();
    history.replaceState({ from: 'list', search: { query: 'lant' } }, '', '/search');
    open();
    expect(await screen.findByRole('link', { name: /The Lantern Years/ })).toBeTruthy();
    expect(screen.getByText(/Streaming details aren't available right now/)).toBeTruthy();
});

it('follows an updated catalogue', async () => {
    history.replaceState({ from: 'list', search: { query: 'renamed' } }, '', '/search');
    open();
    expect(await screen.findByText('No shows match “renamed”.')).toBeTruthy();
    const next = structuredClone(catalogueFixture) as unknown as Catalogue;
    next.shows[0].title = 'Renamed Show';
    data.catalogue = next;
    await act(async () => data.updated?.('/api/shows'));
    expect(await screen.findByRole('link', { name: /Renamed Show/ })).toBeTruthy();
});
