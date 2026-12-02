// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { saveSettings, StoreWipedError } from '../store';
import { __resetForTests, closeDb } from '../store/db';
import { App } from './App';
import { reload } from './reload';

vi.mock('./reload', () => ({ reload: vi.fn() }));

const failure = vi.hoisted(() => ({ error: null as Error | null }));

// A step that saves, so the error handling can be exercised.
vi.mock('./screens/Setup', async () => {
    const store = await import('../store');
    const { useReport } = await import('./errors');
    return {
        Setup: ({ step }: { step: number }) => {
            const report = useReport();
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
    history.replaceState(null, '', '/');
    vi.mocked(reload).mockClear();
});
afterEach(cleanup);

it('renders step 1 for a fresh store and fixes the URL', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Where are you watching?' })).toBeTruthy();
    expect(location.pathname).toBe('/setup/1');
});

it('renders the home screen once setup is complete', async () => {
    await saveSettings({ setupComplete: true, region: 'US' });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Your list' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change my choices' }).getAttribute('href')).toBe('/setup/1');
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
    expect(reload).not.toHaveBeenCalled();
    failure.error = null;
    await userEvent.click(retry);
    expect(await screen.findByText('step 1')).toBeTruthy();
});
