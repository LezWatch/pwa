// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getSettings, isDeletePending, saveSettings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { deleteServerData } from '../data';
import { ReportContext } from '../errors';
import { reload } from '../reload';
import { DeleteDialog } from './DeleteDialog';

vi.mock('../reload', () => ({ reload: vi.fn() }));
const calls = vi.hoisted(() => [] as string[]);
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    deleteServerData: vi.fn(async () => {
        calls.push('server');
    }),
}));
const hold = vi.hoisted(() => ({ finish: null as null | (() => void) }));
vi.mock('../../store', async (orig) => {
    const real = await orig<typeof import('../../store')>();
    return {
        ...real,
        wipeEverything: vi.fn(async () => {
            calls.push('wipe');
            return real.wipeEverything();
        }),
        isDeletePending: vi.fn(() => hold.finish !== null || real.isDeletePending()),
        whenWipeFinishes: vi.fn(() =>
            hold.finish === null ? real.whenWipeFinishes() : new Promise<void>((r) => (hold.finish = r)),
        ),
    };
});

const TITLE = 'Delete everything?';
const BODY = "This removes your filters, watched list and ratings from this device. This can't be undone.";

beforeEach(async () => {
    closeDb();
    __resetForTests();
    calls.length = 0;
    hold.finish = null;
    vi.mocked(reload).mockClear();
    history.replaceState(null, '', '/settings');
    await saveSettings({ region: 'US', setupComplete: true });
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const open = (onClose = vi.fn(), report = vi.fn()) => {
    render(
        <ReportContext.Provider value={report}>
            <DeleteDialog onClose={onClose} />
        </ReportContext.Provider>,
    );
    return { onClose, report };
};

it('is an alert dialog with the C4 wording, focused on Cancel', () => {
    open();
    const dialog = screen.getByRole('alertdialog', { name: TITLE });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByText(BODY)).toBeTruthy();
    expect(dialog.getAttribute('aria-describedby')).toBe(screen.getByText(BODY).id);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Delete everything' })).toBeTruthy();
    expect(dialog.textContent).not.toMatch(/server/i);
});

it('Cancel and Escape close it without deleting', async () => {
    const { onClose } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(calls).toEqual([]);
    expect((await getSettings()).setupComplete).toBe(true);
});

it('Delete everything asks the server hook first, wipes, and reloads to /', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(calls).toEqual(['server', 'wipe']);
    expect(deleteServerData).toHaveBeenCalledTimes(1);
    expect(location.pathname).toBe('/');
    expect((await getSettings()).setupComplete).toBe(false);
});

it('a double tap deletes once', async () => {
    open();
    const button = screen.getByRole('button', { name: 'Delete everything' });
    await userEvent.dblClick(button);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(calls).toEqual(['server', 'wipe']);
});

it('while another tab holds up the delete: Deleting…, then after 3 seconds the close-tabs note, then reload', async () => {
    hold.finish = () => {};
    const { onClose } = open();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));

    expect(await screen.findByText('Deleting…')).toBeTruthy();
    expect(screen.queryByText('Close other LezWatch tabs to finish.')).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
        vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText('Close other LezWatch tabs to finish.')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();

    await act(async () => hold.finish?.());
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
});

it('the close-tabs note never shows when the wipe is not waiting on another tab, however slow the server step', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let serverDone!: () => void;
    vi.mocked(deleteServerData).mockImplementationOnce(() => new Promise<void>((r) => (serverDone = r)));
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await act(async () => {
        vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('Deleting…')).toBeTruthy();
    expect(screen.queryByText('Close other LezWatch tabs to finish.')).toBeNull();
    await act(async () => serverDone());
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(vi.mocked(isDeletePending)).toHaveBeenCalled();
});
