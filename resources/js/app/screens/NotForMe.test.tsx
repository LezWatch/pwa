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
const rows = async () => (await screen.findAllByRole('listitem')).map((li) => li.querySelector('span')!.textContent);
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
