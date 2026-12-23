// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, listHidden, setHidden, type Settings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { OfflineError } from '../data';
import { ReportContext } from '../errors';
import { NotForMe } from './NotForMe';

const data = vi.hoisted(() => ({ catalogue: null as unknown, error: null as Error | null }));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadCatalogue: vi.fn(async () => {
        if (data.error) throw data.error;
        return { data: data.catalogue, fromCache: false };
    }),
}));

const settings: Settings = { ...defaultSettings(), setupComplete: true, region: 'US' };
const titleOf = (id: number) => catalogueFixture.shows.find((s) => s.id === id)!.title;
const NAMED = catalogueFixture.shows.slice(0, 3).map((s) => s.id);

beforeEach(() => {
    closeDb();
    __resetForTests();
    data.catalogue = structuredClone(catalogueFixture);
    data.error = null;
    history.replaceState(null, '', '/settings/not-for-me');
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const open = async (...hidden: number[]) => {
    for (const id of hidden) await setHidden(id, true);
    const report = vi.fn();
    render(
        <ReportContext.Provider value={report}>
            <NotForMe settings={settings} />
        </ReportContext.Provider>,
    );
    return report;
};
const rows = async () => (await screen.findAllByRole('listitem')).map((li) => li.querySelector('.lw-app-settings__name')!.textContent);
const undo = (title: string) => screen.getByRole('button', { name: `Undo Not for me for ${title}` });

it('lists the hidden shows by title, sorted by name', async () => {
    await open(...NAMED);
    const sorted = NAMED.map(titleOf).sort((a, b) => a.localeCompare(b, 'en'));
    // Id order differs from name order, so this really checks the sort.
    expect(sorted).not.toEqual(NAMED.map(titleOf));
    expect(await rows()).toEqual(sorted);
    expect(screen.getByRole('heading', { level: 1, name: 'Not for me' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe('page');
});

it('Undo removes the mark and the row, ending at None yet', async () => {
    await open(NAMED[0], NAMED[1]);
    await rows();
    await userEvent.click(undo(titleOf(NAMED[0])));
    await vi.waitFor(async () => expect(await rows()).toEqual([titleOf(NAMED[1])]));
    expect(await listHidden()).toEqual([NAMED[1]]);
    await userEvent.click(undo(titleOf(NAMED[1])));
    expect(await screen.findByText('None yet')).toBeTruthy();
    expect(await listHidden()).toEqual([]);
});

it('says None yet with nothing marked', async () => {
    await open();
    expect(await screen.findByText('None yet')).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
});

it('names a show the catalogue no longer has, and can still undo it', async () => {
    await open(5, NAMED[0]);
    expect(await rows()).toEqual([titleOf(NAMED[0]), 'A show no longer listed']);
    expect(screen.queryByText("Show titles aren't available right now")).toBeNull();
    await userEvent.click(undo('A show no longer listed'));
    await vi.waitFor(async () => expect(await listHidden()).toEqual([NAMED[0]]));
});

it('without a catalogue, lists ids, says so, and Undo still works', async () => {
    data.error = new OfflineError();
    const report = await open(12, 7);
    expect(await rows()).toEqual(['Show #7', 'Show #12']);
    expect(screen.getByText("Show titles aren't available right now")).toBeTruthy();
    await userEvent.click(undo('Show #7'));
    await vi.waitFor(async () => expect(await rows()).toEqual(['Show #12']));
    expect(await listHidden()).toEqual([12]);
    expect(report).not.toHaveBeenCalled();
});

it('Back goes to Settings', async () => {
    await open();
    await userEvent.click(screen.getByRole('link', { name: 'Back to Settings' }));
    expect(location.pathname).toBe('/settings');
});

it('the Settings tab is highlighted and goes back to Settings', async () => {
    await open();
    const tab = screen.getByRole('link', { name: 'Settings' });
    expect(tab.getAttribute('aria-current')).toBe('page');
    await userEvent.click(tab);
    expect(location.pathname).toBe('/settings');
});

it('after Undo, focus goes to the next row, else the previous one, else None yet', async () => {
    await open(...NAMED);
    const [first, middle, last] = NAMED.map(titleOf).sort((a, b) => a.localeCompare(b, 'en'));
    await rows();
    await userEvent.click(undo(middle));
    await vi.waitFor(() => expect(document.activeElement).toBe(undo(last)));
    await userEvent.click(undo(last));
    await vi.waitFor(() => expect(document.activeElement).toBe(undo(first)));
    await userEvent.click(undo(first));
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByText('None yet')));
});

it('links a listed title to its show, and leaves an unlisted one as text', async () => {
    await open(5, NAMED[0]);
    await rows();
    expect(screen.queryByRole('link', { name: 'A show no longer listed' })).toBeNull();
    const link = screen.getByRole('link', { name: titleOf(NAMED[0]) });
    expect(link.getAttribute('href')).toBe(`/show/${NAMED[0]}`);
    await userEvent.click(link);
    expect(location.pathname).toBe(`/show/${NAMED[0]}`);
});

it('without a catalogue, titles are not links', async () => {
    data.error = new OfflineError();
    await open(7);
    await rows();
    expect(screen.queryByRole('link', { name: 'Show #7' })).toBeNull();
});
