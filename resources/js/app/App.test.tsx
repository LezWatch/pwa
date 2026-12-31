// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { saveSettings, setHidden, setUsageCounts, StoreWipedError } from '../store';
import { CatalogueError } from './data';
import { __resetForTests, closeDb } from '../store/db';
import { App } from './App';
import { goToNewAddress } from './move';
import { reload } from './reload';

vi.mock('./reload', () => ({ reload: vi.fn() }));
// jsdom is always on localhost; this flag stands in for being on pwa.lezwatchtv.com.
const address = vi.hoisted(() => ({ old: false }));
vi.mock('./move', async (orig) => ({
    ...(await orig<typeof import('./move')>()),
    onOldAddress: () => address.old,
    goToNewAddress: vi.fn(),
}));
vi.mock('./data', async (orig) => {
    const catalogue = (await import('../../../tests/Fixtures/app/catalogue.json')).default;
    const availability = (await import('../../../tests/Fixtures/app/availability.json')).default;
    return {
        ...(await orig<typeof import('./data')>()),
        loadCatalogue: vi.fn(async () => ({ data: structuredClone(catalogue), fromCache: false })),
        loadAvailability: vi.fn(async () => ({ data: structuredClone(availability), fromCache: false })),
    };
});

const failure = vi.hoisted(() => ({ error: null as Error | null, renders: [] as number[] }));

// A step that saves, so the error handling can be exercised.
vi.mock('./screens/Setup', async () => {
    const store = await import('../store');
    const { useReport } = await import('./errors');
    const { navigate } = await import('./router');
    return {
        Setup: ({ step }: { step: number }) => {
            const report = useReport();
            failure.renders.push(step);
            return (
                <div>
                    <h1>Where are you watching?</h1>
                    <p>step {step}</p>
                    <button
                        onClick={() => {
                            Promise.resolve()
                                .then(() => {
                                    if (failure.error) throw failure.error;
                                    return store.saveSettings({ region: 'US' });
                                })
                                .catch(report);
                        }}
                    >
                        Save
                    </button>
                    <button
                        onClick={() => {
                            store
                                .saveSettings(step === 1 ? { region: 'US' } : { setupComplete: true })
                                .then(() => navigate(step === 1 ? { name: 'setup', step: 2 } : { name: 'tonight' }))
                                .catch(report);
                        }}
                    >
                        Save and go
                    </button>
                </div>
            );
        },
    };
});

beforeEach(() => {
    // The test setup swaps in a fresh IndexedDB; drop the store's cached connection to the old one.
    closeDb();
    __resetForTests();
    failure.error = null;
    failure.renders.length = 0;
    history.replaceState(null, '', '/');
    vi.mocked(reload).mockClear();
    vi.mocked(goToNewAddress).mockClear();
    address.old = false;
});
afterEach(cleanup);

it('renders step 1 for a fresh store and fixes the URL', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Where are you watching?' })).toBeTruthy();
    expect(location.pathname).toBe('/setup/1');
});

it('renders This week at / once setup is complete', async () => {
    await saveSettings({ setupComplete: true, region: 'US' });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'This week' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Browse all shows' }).getAttribute('href')).toBe('/shows');
});

it('renders the Shows list at /shows', async () => {
    await saveSettings({ setupComplete: true, region: 'US' });
    history.replaceState(null, '', '/shows');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Your Shows' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Help' }).getAttribute('href')).toBe('/help');
});

it('sends /settings to setup step 1 until setup is complete', async () => {
    history.replaceState(null, '', '/settings');
    render(<App />);
    expect(await screen.findByText('step 1')).toBeTruthy();
    expect(location.pathname).toBe('/setup/1');
});

it('renders Settings at /settings once setup is complete', async () => {
    await saveSettings({ setupComplete: true, region: 'US' });
    history.replaceState(null, '', '/settings');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
});

it('sends /help to setup step 1 until setup is complete', async () => {
    history.replaceState(null, '', '/help');
    render(<App />);
    expect(await screen.findByText('step 1')).toBeTruthy();
    expect(location.pathname).toBe('/setup/1');
});

it('Help in the nav opens Help, with Help marked current', async () => {
    await saveSettings({ setupComplete: true, region: 'US', services: ['netflix'] });
    history.replaceState(null, '', '/shows');
    render(<App />);
    await screen.findByRole('heading', { name: 'Your Shows' });
    await userEvent.click(screen.getByRole('link', { name: 'Help' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Help' })).toBeTruthy();
    expect(location.pathname).toBe('/help');
    expect(screen.getByRole('link', { name: 'Help' }).getAttribute('aria-current')).toBe('page');
});

it('Settings in the nav opens Settings, and Filters there opens the filter sheet on Shows', async () => {
    await saveSettings({ setupComplete: true, region: 'US', services: ['netflix'] });
    history.replaceState(null, '', '/shows');
    render(<App />);
    await screen.findByRole('heading', { name: 'Your Shows' });
    await userEvent.click(screen.getByRole('link', { name: 'Settings' }));
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    expect(location.pathname).toBe('/settings');
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(location.pathname).toBe('/shows');
});

it('sends /show/:id to setup step 1 until setup is complete', async () => {
    history.replaceState(null, '', '/show/90001');
    render(<App />);
    expect(await screen.findByText('step 1')).toBeTruthy();
    expect(location.pathname).toBe('/setup/1');
});

it('a show brought back with Undo on Not for me is listed on Shows', async () => {
    await saveSettings({ setupComplete: true, region: 'US', services: 'all' });
    await setHidden(90001, true);
    history.replaceState(null, '', '/shows');
    render(<App />);
    await screen.findByText(/^\d+ shows?$/);
    expect(screen.queryByRole('link', { name: /^The Lantern Years/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Hiding:/ }));
    await userEvent.click(screen.getByRole('link', { name: 'See shows marked Not for me' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Undo Not for me for The Lantern Years' }));
    await screen.findByText('None yet');
    await userEvent.click(screen.getByRole('link', { name: 'Shows' }));
    expect(await screen.findByRole('link', { name: /^The Lantern Years/ })).toBeTruthy();
});

it('tapping a card opens the show, and Back returns to the list', async () => {
    await saveSettings({ setupComplete: true, region: 'US', services: 'all' });
    history.replaceState(null, '', '/shows');
    render(<App />);
    await screen.findByRole('heading', { name: 'Your Shows' });
    await userEvent.click(await screen.findByRole('link', { name: /^The Lantern Years/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' })).toBeTruthy();
    expect(location.pathname).toBe('/show/90001');
    await userEvent.click(screen.getByRole('link', { name: 'Back to your shows' }));
    expect(await screen.findByRole('heading', { name: 'Your Shows' })).toBeTruthy();
    expect(location.pathname).toBe('/shows');
});

it('reloads when another tab wipes the store', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: 'Where are you watching?' });
    const other = new BroadcastChannel('lwtv-store');
    other.postMessage({ type: 'wipe' });
    other.close();
    await vi.waitFor(() => expect(reload).toHaveBeenCalled(), { timeout: 2000 });
});

it('reloads when a save throws StoreWipedError', async () => {
    render(<App />);
    await screen.findByText('step 1');
    failure.error = new StoreWipedError();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
});

it('shows a Try again alert for any other error, then recovers', async () => {
    render(<App />);
    await screen.findByText('step 1');
    failure.error = new Error('boom');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    failure.error = null;
    await userEvent.click(retry);
    expect(await screen.findByText('step 1')).toBeTruthy();
});

it('does not redirect on stale settings after a save then navigate (step 1 to 2)', async () => {
    render(<App />);
    await screen.findByText('step 1');
    const replace = vi.spyOn(history, 'replaceState');
    failure.renders.length = 0;
    await userEvent.click(screen.getByRole('button', { name: 'Save and go' }));
    await screen.findByText('step 2');
    await new Promise((r) => setTimeout(r, 50));
    expect(location.pathname).toBe('/setup/2');
    expect(failure.renders).not.toContain(1);
    expect(replace).not.toHaveBeenCalled();
    replace.mockRestore();
});

it('does not redirect on stale settings after finishing setup (step 6 to Tonight)', async () => {
    await saveSettings({ region: 'US' });
    history.replaceState(null, '', '/setup/6');
    render(<App />);
    await screen.findByText('step 6');
    const replace = vi.spyOn(history, 'replaceState');
    failure.renders.length = 0;
    await userEvent.click(screen.getByRole('button', { name: 'Save and go' }));
    await screen.findByRole('heading', { name: 'This week' });
    await new Promise((r) => setTimeout(r, 50));
    expect(location.pathname).toBe('/');
    expect(failure.renders).not.toContain(1);
    expect(replace).not.toHaveBeenCalled();
    replace.mockRestore();
});

it.each(['/setup/2', '/setup/3', '/setup/4', '/setup/6'])('a cold %s with no region shows step 1, then Continue reaches step 2', async (path) => {
    history.replaceState(null, '', path);
    render(<App />);
    await screen.findByText('step 1');
    expect(location.pathname).toBe('/setup/1');
    await userEvent.click(screen.getByRole('button', { name: 'Save and go' }));
    expect(await screen.findByText('step 2')).toBeTruthy();
    expect(location.pathname).toBe('/setup/2');
});

it('with usage counts on, a reported error sends its kind and never its message', async () => {
    const posts: Array<{ route: string; body: string }> = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (route: string, init: RequestInit) => {
            posts.push({ route, body: String(init.body) });
            return new Response(null, { status: 204 });
        }),
    );
    try {
        await setUsageCounts(true);
        render(<App />);
        await screen.findByText('step 1');
        // The store was read: this week's ping goes.
        await vi.waitFor(() => expect(posts.map((p) => p.route)).toEqual(['/api/usage']));

        failure.error = new CatalogueError('Could not load /api/shows (status 500), secret detail.');
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        await screen.findByRole('button', { name: 'Try again' });

        await vi.waitFor(() => expect(posts.map((p) => p.route)).toEqual(['/api/usage', '/api/usage/errors']));
        expect(JSON.parse(posts[1].body)).toEqual({ version: expect.any(String), kinds: ['catalogue'] });
        expect(posts.map((p) => p.body).join()).not.toMatch(/secret|status|api\/shows/);
    } finally {
        vi.unstubAllGlobals();
    }
});

it('with usage counts off, opening the app and an error send nothing', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
        render(<App />);
        await screen.findByText('step 1');
        failure.error = new Error('boom');
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        await screen.findByRole('button', { name: 'Try again' });
        await new Promise((r) => setTimeout(r, 20));
        expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
        vi.unstubAllGlobals();
    }
});

it('on the old address with setup not done, goes to the new address and shows nothing', async () => {
    address.old = true;
    history.replaceState(null, '', '/setup/1');
    render(<App />);
    await vi.waitFor(() => expect(goToNewAddress).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('heading', { name: 'Where are you watching?' })).toBeNull();
});

it('on the old address once set up, shows the move notice above the screen and stays', async () => {
    address.old = true;
    await saveSettings({ setupComplete: true, region: 'US' });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'This week' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'LezWatch.TV has moved' })).toBeTruthy();
    expect(goToNewAddress).not.toHaveBeenCalled();
});

it('shows no move notice on the new address', async () => {
    await saveSettings({ setupComplete: true, region: 'US' });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'This week' });
    expect(screen.queryByRole('complementary', { name: 'LezWatch.TV has moved' })).toBeNull();
    expect(goToNewAddress).not.toHaveBeenCalled();
});
