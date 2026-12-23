// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
    getSettings,
    getUsageCounts,
    isDeletePending,
    noteError,
    listRatings,
    RatingsApiError,
    saveSettings,
    setRating,
    setUsageCounts,
    setWatched,
    wipeEverything,
} from '../../store';
import { __usageRecordForTests } from '../../store/usage';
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
        listRatings: vi.fn(real.listRatings),
        whenWipeFinishes: vi.fn(() =>
            hold.finish === null ? real.whenWipeFinishes() : new Promise<void>((r) => (hold.finish = r)),
        ),
    };
});

const TITLE = 'Delete everything?';
const BODY =
    'This removes your filters, watched list, ratings, and Liked and Not for me marks from this device, and deletes your ratings from our server. This cannot be undone.';
const FAILED = "We're sorry, our robots aren't able to confirm your ratings were deleted from our server.";
const BUSY = 'Our robots were unable to delete your ratings right now. Please try again in a minute.';
const REFUSED =
    'Our robots were totally unable to delete your ratings. You can delete everything on your phone, and your rating data is totally anonymized so no one will know.';
const offline = () => new RatingsApiError('/api/ratings timed out.', null, null, true);
const unreachable = () => new RatingsApiError('/api/ratings could not reach the server.', null, null, true);
const limited = () => new RatingsApiError('/api/ratings answered 429.', null, 429, true, 30);
const down = () => new RatingsApiError('/api/ratings answered 503.', null, 503, true);
const badSignature = () => new RatingsApiError('/api/ratings answered 401 invalid_signature.', 'invalid_signature', 401, false);
const skewed = () => new RatingsApiError('/api/ratings answered 401 clock_skew.', 'clock_skew', 401, false);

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

it('Delete my data clears the usage counts\' state too: the setting goes back to off', async () => {
    vi.stubGlobal('navigator', { ...navigator, onLine: false }); // nothing is sent meanwhile
    await setUsageCounts(true);
    await noteError('store');
    expect(await getUsageCounts()).toBe(true);

    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

    expect(await getUsageCounts()).toBe(false);
    expect(await __usageRecordForTests()).toBeUndefined();
    vi.unstubAllGlobals();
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

it.each([
    ['a timeout', offline],
    ['a network error', unreachable],
])('after %s, it says the delete may not have landed and offers both choices', async (_, error) => {
    vi.mocked(deleteServerData).mockRejectedValueOnce(error());
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(FAILED);
    expect(screen.getByRole('button', { name: 'Delete from this phone only' })).toBeTruthy();
});

it.each([
    [1, "We're sorry, our robots aren't able to confirm your rating was deleted from our server."],
    [2, "We're sorry, our robots aren't able to confirm your ratings were deleted from our server."],
])('with %i rating(s) on this device, the no-answer message uses the right plural', async (count, text) => {
    for (let showId = 1; showId <= count; showId++) {
        await setWatched(showId, true);
        await setRating(showId, 4);
    }
    vi.mocked(deleteServerData).mockRejectedValueOnce(offline());
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('status').textContent).toBe(text);
});

it('if the ratings cannot be counted, the no-answer message says rating(s)', async () => {
    vi.mocked(listRatings).mockRejectedValueOnce(new Error('IndexedDB broke'));
    vi.mocked(deleteServerData).mockRejectedValueOnce(offline());
    const { report } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('status').textContent).toBe(
        "We're sorry, our robots aren't able to confirm your rating(s) were deleted from our server.",
    );
    expect(report).not.toHaveBeenCalled();
});

it.each([
    ['a 429', limited],
    ['a 5xx', down],
])('after %s, it says to try again in a minute and offers both choices', async (_, error) => {
    vi.mocked(deleteServerData).mockRejectedValueOnce(error());
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('status').textContent).toBe(BUSY);
    expect(screen.getByRole('button', { name: 'Delete from this phone only' })).toBeTruthy();
    expect(document.activeElement).toBe(tryAgain);
});

it.each([
    ['invalid_signature', badSignature],
    ['a clock_skew that outlived the re-sign', skewed],
])('after %s, retrying cannot help: no Try again, only Delete from this phone only', async (_, error) => {
    vi.mocked(deleteServerData).mockRejectedValueOnce(error());
    const { report } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    const phoneOnly = await screen.findByRole('button', { name: 'Delete from this phone only' });
    expect(screen.getByRole('status').textContent).toBe(REFUSED);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete everything' })).toBeNull();
    expect(document.activeElement).toBe(phoneOnly);
    expect(wipeEverything).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();

    await userEvent.click(phoneOnly);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(deleteServerData).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['wipe']);
});

it('a retry that is refused drops Try again and moves focus to Delete from this phone only', async () => {
    vi.mocked(deleteServerData).mockRejectedValueOnce(down()).mockRejectedValueOnce(badSignature());
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => expect(screen.getByRole('status').textContent).toBe(REFUSED));
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete from this phone only' }));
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
