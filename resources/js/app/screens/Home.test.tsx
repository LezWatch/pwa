// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultSettings } from '../../store';
import { Home } from './Home';

const update = vi.hoisted(() => ({ ready: false, reload: vi.fn() }));
vi.mock('../sw-register', () => ({ useUpdateReady: () => update }));

afterEach(() => {
    cleanup();
    update.ready = false;
    update.reload.mockReset();
});

it('says nothing about updates when none is waiting', () => {
    render(<Home settings={defaultSettings()} />);
    expect(screen.queryByText(/A new version is ready/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
});

it('offers a reload when a new version is ready', async () => {
    update.ready = true;
    render(<Home settings={defaultSettings()} />);

    expect(screen.getByText(/A new version is ready\./)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(update.reload).toHaveBeenCalledTimes(1);
});
