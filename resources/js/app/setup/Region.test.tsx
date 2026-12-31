// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import { getSettings, saveSettings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { OfflineError } from '../data';
import { ReportContext } from '../errors';
import { Region } from './Region';

const avail = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadAvailability: vi.fn(async () => {
        if (avail.value instanceof Error) throw avail.value;
        return { data: avail.value, fromCache: false };
    }),
}));

const zone = vi.hoisted(() => ({ value: 'Europe/Berlin' }));
vi.mock('./device', async (orig) => ({
    ...(await orig<typeof import('./device')>()),
    deviceTimeZone: () => zone.value,
}));

beforeEach(() => {
    closeDb();
    __resetForTests();
    avail.value = structuredClone(availabilityFixture);
    history.replaceState(null, '', '/setup/1');
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE']);
    zone.value = 'Europe/Berlin';
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const country = async () => (await screen.findByLabelText('Country')) as HTMLSelectElement;
const tile = (name: string) => screen.getByRole('button', { name });
const cont = () => screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;

it('disables Continue until a country and one service are chosen', async () => {
    render(<Region />);
    const select = await country();
    expect(cont().disabled).toBe(true);
    await userEvent.selectOptions(select, 'United States');
    expect(cont().disabled).toBe(true);
    await userEvent.click(tile('Netflix'));
    expect(cont().disabled).toBe(false);
    await userEvent.click(tile('Netflix'));
    expect(cont().disabled).toBe(true);
});

it('defaults the country from the time zone over the language', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
    zone.value = 'Europe/London';
    render(<Region />);
    expect((await country()).value).toBe('United Kingdom');
    expect(cont().disabled).toBe(true);
});

it('saves nothing when no service is picked', async () => {
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United States');
    await userEvent.click(cont());
    expect(location.pathname).toBe('/setup/1');
    expect((await getSettings()).region).toBeNull();
});

it('saves the picked tiles and the region', async () => {
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United States');
    await userEvent.click(tile('Netflix'));
    await userEvent.click(tile('Hulu'));
    expect(tile('Netflix').getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(cont());
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/2'));
    const s = await getSettings();
    expect(s.region).toBe('US');
    expect([...(s.services as string[])].sort()).toEqual(['hulu', 'netflix']);
});

it('Show all services adds the rest tiles', async () => {
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United States');
    expect(screen.queryByRole('button', { name: /BBC iPlayer/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show all services' }));
    expect(screen.getByRole('button', { name: /BBC iPlayer/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show all services' })).toBeNull();
});

it('hides Show all services when there is nothing more', async () => {
    const a = structuredClone(availabilityFixture);
    a.regions.US.services = [...a.regions.US.services, 'bbc-iplayer', 'cbc-gem', 'crave'];
    avail.value = a;
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United States');
    expect(screen.queryByRole('button', { name: 'Show all services' })).toBeNull();
});

it('shows the exact on-device alert and the attribution link', async () => {
    render(<Region />);
    await country();
    expect(screen.getByText('On this device:')).toBeTruthy();
    expect(
        screen.getByText(
            'No account and no sign-in. Your filters, watched list, liked shows and Not for me list stay on your phone. If you rate a show, we send only the rating and an anonymous key. No name, no email.',
            { exact: false },
        ),
    ).toBeTruthy();
    expect(screen.getByText(/Powered by/).textContent).toBe('Powered by TMDB and JustWatch');
    const tmdb = screen.getByRole('link', { name: /TMDB/ });
    const jw = screen.getByRole('link', { name: /JustWatch/ });
    // No country yet (the fixture has no German region), so TMDB gets the default.
    expect(tmdb.getAttribute('href')).toBe('https://www.themoviedb.org/?language=en-US');
    expect(jw.getAttribute('href')).toBe('https://www.justwatch.com/');
    for (const link of [tmdb, jw]) {
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
});

it('points TMDB at the chosen country in the phone\'s language', async () => {
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United Kingdom');
    // The phone's language is German (beforeEach), so the UK gives de-GB.
    expect(screen.getByRole('link', { name: /TMDB/ }).getAttribute('href')).toBe(
        'https://www.themoviedb.org/?language=de-GB',
    );
});

it('starts from the saved choices', async () => {
    await saveSettings({ region: 'US', services: ['hulu'] });
    render(<Region />);
    expect((await country()).value).toBe('United States');
    expect(tile('Hulu').getAttribute('aria-pressed')).toBe('true');
    expect(tile('Netflix').getAttribute('aria-pressed')).toBe('false');
});

it('shows no tile pressed when the saved value is all', async () => {
    await saveSettings({ region: 'US', services: 'all' });
    render(<Region />);
    await country();
    expect(screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(0);
    expect(cont().disabled).toBe(true);
});

it('keeps only the services the new region has when the country changes', async () => {
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United States');
    await userEvent.click(tile('Netflix'));
    await userEvent.click(tile('Hulu'));
    await userEvent.selectOptions(await country(), 'United Kingdom');
    expect(tile('Netflix').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: /Hulu/ })).toBeNull();
    await userEvent.click(cont());
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/2'));
    expect((await getSettings()).services).toEqual(['netflix']);
});

it('shows the offline alert when nothing is cached', async () => {
    avail.value = new OfflineError();
    const report = vi.fn();
    render(
        <ReportContext.Provider value={report}>
            <Region />
        </ReportContext.Provider>,
    );
    expect(
        await screen.findByText("You're offline, and the show list hasn't downloaded yet. Connect once to finish setup."),
    ).toBeTruthy();
    expect(report).not.toHaveBeenCalled();
    // Still in setup: the progress and Continue stay.
    expect(screen.getByText(/Step 1 of 6/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
});

it('offline after setup shows Save mode', async () => {
    await saveSettings({ region: 'US', services: ['netflix'], setupComplete: true });
    avail.value = new OfflineError();
    const report = vi.fn();
    render(
        <ReportContext.Provider value={report}>
            <Region />
        </ReportContext.Provider>,
    );
    expect(
        await screen.findByText(
            "You're offline, so the list of countries and services can't load. Connect to change your region.",
        ),
    ).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Step 1 of 6/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(screen.queryByText(/finish setup/)).toBeNull();
    expect(report).not.toHaveBeenCalled();
});

it('drops a rest-only pick on a country change, even with Show all open', async () => {
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United States');
    await userEvent.click(screen.getByRole('button', { name: 'Show all services' }));
    await userEvent.click(tile('BBC iPlayer'));
    await userEvent.click(tile('Netflix'));
    // GB lists bbc-iplayer; use a region that does not: go GB then back to US.
    await userEvent.selectOptions(await country(), 'United Kingdom');
    expect(tile('BBC iPlayer').getAttribute('aria-pressed')).toBe('true');
    await userEvent.selectOptions(await country(), 'United States');
    expect(tile('Netflix').getAttribute('aria-pressed')).toBe('true');
    expect(tile('BBC iPlayer').getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(cont());
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/2'));
    expect((await getSettings()).services).toEqual(['netflix']);
});

it('on reload keeps a saved rest-only service pressed with Show all open', async () => {
    await saveSettings({ region: 'US', services: ['bbc-iplayer'] });
    render(<Region />);
    await country();
    expect(tile('BBC iPlayer').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Show all services' })).toBeNull();
});

it('after setup is complete, the button says Save and goes to the list in place of this entry', async () => {
    await saveSettings({ setupComplete: true, region: 'US', services: ['netflix'] });
    render(<Region />);
    await country();
    await userEvent.click(tile('Hulu'));
    const before = history.length;
    const save = await screen.findByRole('button', { name: 'Save' });
    await userEvent.click(save);
    await vi.waitFor(() => expect(location.pathname).toBe('/shows'));
    expect(history.length).toBe(before);
    const s = await getSettings();
    expect(s.region).toBe('US');
    expect([...(s.services as string[])].sort()).toEqual(['hulu', 'netflix']);
});

it('opened from Settings, Save goes back to Settings in place of this entry', async () => {
    await saveSettings({ setupComplete: true, region: 'US', services: ['netflix'] });
    history.replaceState({ from: 'settings' }, '', '/setup/1');
    render(<Region />);
    await country();
    const before = history.length;
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/settings'));
    expect(history.length).toBe(before);
});

it('shows the setup progress only while setup is unfinished', async () => {
    render(<Region />);
    await country();
    expect(screen.getByText('Step 1 of 6')).toBeTruthy();
    cleanup();

    await saveSettings({ setupComplete: true, region: 'US', services: ['netflix'] });
    render(<Region />);
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.queryByText('Step 1 of 6')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
});

const search = () => screen.getByLabelText('Search services') as HTMLInputElement;

it('searches every service by name, including ones outside the country list', async () => {
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United States');
    await userEvent.type(search(), 'bbc');
    expect(screen.getByRole('button', { name: /BBC iPlayer/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Netflix' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show all services' })).toBeNull();
});

it('matches without case and says when nothing matches', async () => {
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United States');
    await userEvent.type(search(), 'NETF');
    expect(tile('Netflix')).toBeTruthy();
    await userEvent.clear(search());
    await userEvent.type(search(), 'zzz');
    expect(screen.getByText('No services match “zzz”.')).toBeTruthy();
    await userEvent.clear(search());
    expect(tile('Netflix')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show all services' })).toBeTruthy();
});

it('keeps a pick that the search hides, and saves it', async () => {
    render(<Region />);
    await userEvent.selectOptions(await country(), 'United States');
    await userEvent.click(tile('Netflix'));
    await userEvent.type(search(), 'bbc');
    await userEvent.click(screen.getByRole('button', { name: /BBC iPlayer/ }));
    expect(cont().disabled).toBe(false);
    await userEvent.click(cont());
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/2'));
    expect([...((await getSettings()).services as string[])].sort()).toEqual(['bbc-iplayer', 'netflix']);
});

it('has no service search until a country is chosen', async () => {
    render(<Region />);
    await country();
    expect(screen.queryByLabelText('Search services')).toBeNull();
});
