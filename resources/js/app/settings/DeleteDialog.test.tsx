// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getSettings, isDeletePending, RatingsApiError, saveSettings, wipeEverything } from '../../store';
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
const BODY =
    'This removes your filters, watched list and ratings from this device, and deletes your ratings from our server. This cannot be undone.';
const FAILED = "We couldn't reach our server, so nothing has been deleted yet.";
const offline = () => new RatingsApiError('/api/ratings timed out.', null, null, true);

beforeEach(async () => {
    closeDb();
    __resetForTests();
    calls.length = 0;
    hold.finish = null;
    vi.mocked(reload).mockClear();
    // A reset, not a clear: a test that fails early must not leave its queued rejections behind.
    vi.mocked(deleteServerData)
        .mockReset()
        .mockImplementation(async () => {
            calls.push('server');
        });
    vi.mocked(wipeEverything).mockClear();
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

it('with no key on this device, Delete everything sends nothing to the server and wipes, as before', async () => {
    const real = await vi.importActual<typeof import('../data')>('../data');
    vi.mocked(deleteServerData).mockImplementationOnce(real.deleteServerData);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    try {
        open();
        await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
        await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
        expect(fetch).not.toHaveBeenCalled();
        expect(calls).toEqual(['wipe']);
    } finally {
        vi.unstubAllGlobals();
    }
});

it('when the server delete fails, the device is not wiped and the two choices replace Delete everything', async () => {
    vi.mocked(deleteServerData).mockRejectedValueOnce(offline());
    const { onClose, report } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));

    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('status').textContent).toBe(FAILED);
    expect(screen.getByRole('button', { name: 'Delete from this phone only' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete everything' })).toBeNull();
    expect(document.activeElement).toBe(tryAgain);
    expect(wipeEverything).not.toHaveBeenCalled();
    expect((await getSettings()).setupComplete).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();

    // Cancel and Escape work again.
    const cancel = screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(false);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(cancel);
    expect(onClose).toHaveBeenCalledTimes(2);
});

it('Try again asks the server again, then wipes and reloads', async () => {
    vi.mocked(deleteServerData).mockRejectedValueOnce(offline());
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(deleteServerData).toHaveBeenCalledTimes(2);
    expect(calls).toEqual(['server', 'wipe']);
    expect((await getSettings()).setupComplete).toBe(false);
});

it('a second failure shows the message again and keeps both choices', async () => {
    vi.mocked(deleteServerData).mockRejectedValueOnce(offline()).mockRejectedValueOnce(offline());
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => expect(deleteServerData).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(screen.getByRole('status').textContent).toBe(FAILED));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Try again' }));
    expect(wipeEverything).not.toHaveBeenCalled();
});

it('Delete from this phone only wipes without asking the server, and reloads to /', async () => {
    vi.mocked(deleteServerData).mockRejectedValueOnce(offline());
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete from this phone only' }));

    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(deleteServerData).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['wipe']);
    expect(location.pathname).toBe('/');
    expect((await getSettings()).setupComplete).toBe(false);
});

it('an unexpected error from the server step is still reported', async () => {
    const boom = new Error('IndexedDB broke');
    vi.mocked(deleteServerData).mockRejectedValueOnce(boom);
    const { report } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith(boom));
    expect(wipeEverything).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});
