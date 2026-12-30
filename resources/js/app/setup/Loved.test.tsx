// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isHidden, isLiked, isWatched, listLikedRecords, saveSettings, sendRating, setHidden, setLiked, setRating, setWatched } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { loadCatalogue, OfflineError } from '../data';
import { ReportContext } from '../errors';
import { catalogue, show } from '../search/test-helpers';
import { Loved } from './Loved';

const cat = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadCatalogue: vi.fn(async () => {
        if (cat.value instanceof Error) throw cat.value;
        return { data: cat.value, fromCache: false };
    }),
}));

// The real store, with spies to see what was called and a way to make one save fail.
vi.mock('../../store', async (orig) => {
    const store = await orig<typeof import('../../store')>();
    return {
        ...store,
        setLiked: vi.fn(store.setLiked),
        listLikedRecords: vi.fn(store.listLikedRecords),
        setRating: vi.fn(store.setRating),
        sendRating: vi.fn(store.sendRating),
    };
});

const gentleman = show('Gentleman Jack', { id: 101, we_love: true, year_start: 2019, year_end: 2022 });
const carmilla = show('Carmilla', { id: 102, we_love: true });
const feelGood = show('Feel Good', { id: 103, we_love: true });
const zed = show('Zed', { id: 104 });

const report = vi.fn();
function open(setupComplete = false) {
    return render(
        <ReportContext.Provider value={report}>
            <Loved setupComplete={setupComplete} />
        </ReportContext.Provider>,
    );
}

const toggle = (title: string) => screen.getByRole('button', { name: `Liked: ${title}` });
const pressed = (title: string, value: boolean) =>
    vi.waitFor(() => expect(toggle(title).getAttribute('aria-pressed')).toBe(String(value)));
const ready = () => screen.findByRole('button', { name: 'Liked: Carmilla' });
const titles = () =>
    screen.getAllByRole('listitem').map((r) => r.querySelector('.lw-app-search__title')!.firstChild!.textContent);

beforeEach(async () => {
    closeDb();
    __resetForTests();
    cat.value = catalogue([gentleman, carmilla, feelGood, zed]);
    await saveSettings({ region: 'US' });
    history.replaceState(null, '', '/setup/4');
    report.mockClear();
    vi.mocked(setLiked).mockClear();
    vi.mocked(setRating).mockClear();
    vi.mocked(sendRating).mockClear();
});
afterEach(cleanup);

it('lists Shows We Love A to Z, under the heading, and not other shows', async () => {
    open();
    await ready();
    expect(screen.getByRole('heading', { level: 1, name: "Shows you've loved" })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Shows We Love' })).toBeTruthy();
    expect(titles()).toEqual(['Carmilla', 'Feel Good', 'Gentleman Jack']);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
});

it('one tap on the thumbs-up likes it once and marks it watched; a second unlikes it and leaves it watched', async () => {
    open();
    await ready();
    await userEvent.click(toggle('Carmilla'));
    await pressed('Carmilla', true);
    expect(vi.mocked(setLiked)).toHaveBeenCalledOnce();
    await vi.waitFor(async () => expect(await isLiked(102)).toBe(true));
    expect(await isWatched(102)).toBe(true);

    await userEvent.click(toggle('Carmilla'));
    await pressed('Carmilla', false);
    await vi.waitFor(async () => expect(await isLiked(102)).toBe(false));
    expect(await isWatched(102)).toBe(true);
});

it('a tap on the row title toggles it too', async () => {
    open();
    await ready();
    await userEvent.click(screen.getByText('Feel Good'));
    await pressed('Feel Good', true);
    await vi.waitFor(async () => expect(await isLiked(103)).toBe(true));
});

it('never rates', async () => {
    open();
    await ready();
    await userEvent.click(toggle('Carmilla'));
    await userEvent.click(toggle('Feel Good'));
    await pressed('Feel Good', true);
    expect(vi.mocked(setRating)).not.toHaveBeenCalled();
    expect(vi.mocked(sendRating)).not.toHaveBeenCalled();
});

it('a show rated before shows "Rated" and no toggle, and a tap on it does nothing', async () => {
    await setWatched(102, true);
    await setRating(102, 5);
    vi.mocked(setRating).mockClear();
    open();
    await screen.findByRole('button', { name: 'Liked: Feel Good' });
    expect(screen.queryByRole('button', { name: 'Liked: Carmilla' })).toBeNull();
    const row = screen.getByText('Carmilla').closest('li')!;
    expect(within(row).getByText('Rated')).toBeTruthy();
    await userEvent.click(screen.getByText('Carmilla'));
    expect(vi.mocked(setLiked)).not.toHaveBeenCalled();
});

it('a show liked before shows pressed and counts', async () => {
    await setLiked(101, true);
    vi.mocked(setLiked).mockClear();
    open();
    await pressed('Gentleman Jack', true);
    expect(screen.getByText('1 liked')).toBeTruthy();
});

it('liking a Not for me show clears Not for me', async () => {
    await setHidden(103, true);
    open();
    await ready();
    await userEvent.click(toggle('Feel Good'));
    await pressed('Feel Good', true);
    await vi.waitFor(async () => expect(await isHidden(103)).toBe(false));
});

it('a like from a search result counts', async () => {
    open();
    await ready();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search shows' }), 'zed');
    await userEvent.click(toggle('Zed'));
    await pressed('Zed', true);
    expect(screen.getByText('1 liked')).toBeTruthy();
    await vi.waitFor(async () => expect(await isLiked(104)).toBe(true));
});

it('two quick clicks change the state once', async () => {
    open();
    await ready();
    fireEvent.click(toggle('Carmilla'));
    fireEvent.click(toggle('Carmilla'));
    await pressed('Carmilla', true);
    await vi.waitFor(async () => expect(await isLiked(102)).toBe(true));
    expect(vi.mocked(setLiked)).toHaveBeenCalledOnce();
});

it('a failed write puts the toggle back and reports', async () => {
    const boom = new Error('disk full');
    vi.mocked(setLiked).mockRejectedValueOnce(boom);
    open();
    await ready();
    await userEvent.click(toggle('Carmilla'));
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith(boom));
    await pressed('Carmilla', false);
});

it('counts, hints and names the button by how many are liked', async () => {
    const hint = 'Pick 3 or more for better suggestions.';
    open();
    await ready();
    expect(screen.getByText(hint)).toBeTruthy();
    expect(screen.queryByText(/ liked$/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeTruthy();

    await userEvent.click(toggle('Carmilla'));
    await userEvent.click(toggle('Feel Good'));
    expect(screen.getByText('2 liked')).toBeTruthy();
    expect(screen.getByText(hint)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();

    await userEvent.click(toggle('Gentleman Jack'));
    expect(screen.getByText('3 liked')).toBeTruthy();
    expect(screen.queryByText(hint)).toBeNull();
});

it('Skip for now goes to step 5', async () => {
    open();
    await ready();
    expect(screen.getByText('Step 4 of', { exact: false })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/5'));
});

it('Continue goes to step 5', async () => {
    open();
    await ready();
    await userEvent.click(toggle('Carmilla'));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/5'));
});

it('after setup: no progress bar, and Done goes to Settings in place of this entry', async () => {
    open(true);
    await ready();
    expect(screen.queryByText('Step 4 of', { exact: false })).toBeNull();
    const before = history.length;
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/settings'));
    expect(history.length).toBe(before);
});

it('offline during setup: the setup alert', async () => {
    cat.value = new OfflineError();
    open();
    expect(await screen.findByText(/Connect once to finish setup\./)).toBeTruthy();
});

it('offline after setup: its own wording', async () => {
    cat.value = new OfflineError();
    open(true);
    expect(await screen.findByText(/Connect to pick shows you've loved\./)).toBeTruthy();
    expect(screen.queryByText('Step 4 of', { exact: false })).toBeNull();
});

it('un-liking a show liked this visit keeps its watched check, as the store keeps it watched', async () => {
    open();
    await ready();
    const row = () => screen.getByText('Carmilla').closest('li')!;
    expect(within(row()).queryByRole('img', { name: 'Watched' })).toBeNull();
    await userEvent.click(toggle('Carmilla'));
    await pressed('Carmilla', true);
    expect(await within(row()).findByRole('img', { name: 'Watched' })).toBeTruthy();
    await userEvent.click(toggle('Carmilla'));
    await pressed('Carmilla', false);
    expect(within(row()).getByRole('img', { name: 'Watched' })).toBeTruthy();
    await vi.waitFor(async () => expect(await isWatched(102)).toBe(true));
});

it('shows no rows until the device has said what is liked, so a tap is never lost', async () => {
    let answer: (records: []) => void = () => {};
    vi.mocked(listLikedRecords).mockImplementationOnce(() => new Promise((r) => (answer = r)));
    open();
    await vi.waitFor(() => expect(vi.mocked(loadCatalogue)).toHaveBeenCalled());
    // Let the catalogue and settings arrive while the marks are still held.
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Carmilla')).toBeNull();
    answer([]);
    expect(await screen.findByRole('button', { name: 'Liked: Carmilla' })).toBeTruthy();
});

it('goes back to Something new when opened from there', async () => {
    history.replaceState({ from: 'tonight-new' }, '', '/setup/4');
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    open(true);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(back).toHaveBeenCalledOnce();
    expect(location.pathname).toBe('/setup/4');
    back.mockRestore();
});
