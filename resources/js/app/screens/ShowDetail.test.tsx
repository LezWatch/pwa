// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, isWatched, saveSettings, setWatched, type Settings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { OfflineError } from '../data';
import { ReportContext } from '../errors';
import { SHOW_FROM_LIST } from '../router';
import type { Catalogue } from '../types';
import { ShowDetail } from './ShowDetail';

const data = vi.hoisted(() => ({ catalogue: null as unknown, error: null as Error | null }));
vi.mock('../data', async (orig) => {
    const availability = (await import('../../../../tests/Fixtures/app/availability.json')).default;
    return {
        ...(await orig<typeof import('../data')>()),
        loadCatalogue: vi.fn(async () => {
            if (data.error) throw data.error;
            return { data: data.catalogue, fromCache: false };
        }),
        loadAvailability: vi.fn(async () => {
            if (data.error) throw data.error;
            return { data: structuredClone(availability), fromCache: false };
        }),
    };
});

// The real store, with a way to make one save fail.
vi.mock('../../store', async (orig) => {
    const store = await orig<typeof import('../../store')>();
    return { ...store, setWatched: vi.fn(store.setWatched) };
});

// Every service, so the fixture's shows all have one.
const base: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: 'all' };

beforeEach(async () => {
    closeDb();
    __resetForTests();
    data.catalogue = structuredClone(catalogueFixture);
    data.error = null;
    history.replaceState(null, '', '/show/90001');
    await saveSettings(base);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const open = async (id = 90001, report = vi.fn()) => {
    render(
        <ReportContext.Provider value={report}>
            <ShowDetail id={id} settings={base} />
        </ReportContext.Provider>,
    );
    return report;
};
const watchButton = () => screen.getByRole('button', { name: 'Mark as watched' });

it('shows the title, the card text and the LWTV score meter', async () => {
    await open();
    expect(await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' })).toBeTruthy();
    expect(screen.getByText('2019 · Series')).toBeTruthy();
    // The same one trope the card shows.
    expect(screen.getByText('Period drama')).toBeTruthy();
    expect(screen.getByText('Max')).toBeTruthy();
    expect(screen.queryByText('Max · Gold star')).toBeNull();
    // The tier is the star beside the name, named for screen readers, not written out.
    expect(screen.getByRole('img', { name: 'Gold star' })).toBeTruthy();
    expect(screen.getByText('Low warning')).toBeTruthy();
    const meter = screen.getByRole('meter', { name: 'LWTV score out of 100' });
    expect(meter.getAttribute('aria-valuenow')).toBe('84');
});

it('shows N/A for an unscored show, and no warning line', async () => {
    await open(90004);
    await screen.findByRole('heading', { level: 1, name: 'Harbor Street' });
    const score = screen.getByRole('region', { name: 'LWTV score' });
    expect(within(score).getByText('N/A')).toBeTruthy();
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.queryByText('No warning listed')).toBeNull();
    expect(screen.queryByRole('img', { name: 'Gold star' })).toBeNull();
});

it('has a separate viewer score card that says there are not enough ratings yet', async () => {
    await open();
    const card = await screen.findByRole('region', { name: 'Viewer score' });
    expect(within(card).getByText('Not enough ratings yet')).toBeTruthy();
    expect(within(card).getByText('A score shows once more people have rated this show.')).toBeTruthy();
    // The popcorn icon is decoration only.
    expect(card.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // Not inside the LWTV score box.
    expect(screen.getByRole('region', { name: 'LWTV score' }).contains(card)).toBe(false);
});

it('never uses stars, hearts or a "controversial" flag for the viewer score', async () => {
    await open();
    const card = await screen.findByRole('region', { name: 'Viewer score' });
    expect(card.textContent).not.toMatch(/star|heart|[★☆♥♡]/i);
    expect(document.body.textContent).not.toMatch(/controversial/i);
});

it('marks a show as watched on the device, and unmarks it', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(screen.getByText('Mark this show as watched to rate it.')).toBeTruthy();

    await userEvent.click(watchButton());
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('true'));
    expect(await isWatched(90001)).toBe(true);
    expect(screen.queryByText('Mark this show as watched to rate it.')).toBeNull();

    await userEvent.click(watchButton());
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(await isWatched(90001)).toBe(false);
});

it('once watched, shows Rate this show, inert until rating arrives', async () => {
    await open();
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(screen.queryByRole('button', { name: 'Rate this show' })).toBeNull();

    await userEvent.click(watchButton());
    const rate = await screen.findByRole('button', { name: 'Rate this show' });
    // Still focusable and announced, but it says why it does nothing yet.
    expect(rate.getAttribute('aria-disabled')).toBe('true');
    expect(rate.hasAttribute('disabled')).toBe(false);
    const note = document.getElementById(rate.getAttribute('aria-describedby') ?? '');
    expect(note?.textContent).toBe('Rating comes in a later update.');
    const before = location.pathname;
    await userEvent.click(rate);
    expect(location.pathname).toBe(before);
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.click(watchButton());
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Rate this show' })).toBeNull());
});

it('starts pressed for a show already watched', async () => {
    await setWatched(90001, true);
    await open();
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('true'));
});

it('reports a failed save and keeps the button as it was', async () => {
    const report = await open();
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    vi.mocked(setWatched).mockRejectedValueOnce(new Error('disk full'));
    await userEvent.click(watchButton());
    await vi.waitFor(() => expect(report).toHaveBeenCalled());
    expect(watchButton().getAttribute('aria-pressed')).toBe('false');
});

it('a show not in the cached list gets a not-found state with a way back', async () => {
    await open(123456);
    expect(await screen.findByRole('heading', { level: 1, name: "We can't find that show" })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark as watched' })).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Back to your shows' }));
    expect(location.pathname).toBe('/');
});

it('offline with no saved list, it says so and offers the way back', async () => {
    data.error = new OfflineError();
    const report = await open();
    expect(await screen.findByText(/You're offline/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to your shows' })).toBeTruthy();
    expect(report).not.toHaveBeenCalled();
});

it('reports any other load failure', async () => {
    data.error = new Error('500');
    const report = await open();
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith(data.error));
});

it('Back goes back in history when the list opened the show', async () => {
    history.replaceState(SHOW_FROM_LIST, '', '/show/90001');
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const link = screen.getByRole('link', { name: 'Back to your shows' });
    expect(link.getAttribute('href')).toBe('/');
    await userEvent.click(link);
    expect(back).toHaveBeenCalledOnce();
});

it('Back opens the list when the show was opened directly', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await userEvent.click(screen.getByRole('link', { name: 'Back to your shows' }));
    expect(location.pathname).toBe('/');
});

it('has the main nav, with Shows as the current screen', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Shows' }).getAttribute('aria-current')).toBe('page');
});

it('works with a catalogue that has no format for the show', async () => {
    const c = data.catalogue as Catalogue;
    c.shows[0] = { ...c.shows[0], formats: [], year_start: null };
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    expect(screen.getByText('Max')).toBeTruthy();
});

it('puts the on-air badge on the year line, and a skull by the name for a death', async () => {
    const c = data.catalogue as Catalogue;
    c.shows[0] = { ...c.shows[0], on_air: true, queer_death: true };
    await open();
    const title = await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    expect(screen.getByText('on-air').closest('p')?.textContent).toBe('2019 · Series on-air');
    const skull = screen.getByRole('img', { name: 'A queer character dies' });
    expect(title.parentElement?.contains(skull)).toBe(true);
});

it('has no emoji', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
});
