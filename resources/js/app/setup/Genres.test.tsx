// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { getSettings, saveSettings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { OfflineError } from '../data';
import type { Catalogue } from '../types';
import { Genres } from './Genres';

const cat = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadCatalogue: vi.fn(async () => {
        if (cat.value instanceof Error) throw cat.value;
        return { data: cat.value, fromCache: false };
    }),
}));

/** The fixture with three genres, so include and exclude can both be shown. */
function threeGenres(): Catalogue {
    const c = structuredClone(catalogueFixture) as unknown as Catalogue;
    c.terms.genres = {
        301: { slug: 'drama', name: 'Drama' },
        302: { slug: 'comedy', name: 'Comedy' },
        303: { slug: 'sci-fi', name: 'Science fiction' },
    };
    return c;
}

beforeEach(() => {
    closeDb();
    __resetForTests();
    cat.value = threeGenres();
    history.replaceState(null, '', '/setup/2');
});
afterEach(cleanup);

const radio = (word: string, genre: string) => screen.getByRole('radio', { name: `${word} ${genre}` }) as HTMLInputElement;
const ready = () => screen.findByRole('radiogroup', { name: 'Drama' });

it('is step 2 of 5, "Choose your genres", with the genre intro', async () => {
    render(<Genres />);
    await ready();
    expect(screen.getByText('Step 2 of 5')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Choose your genres' })).toBeTruthy();
    const intro = document.querySelector('.lw-app-setup__intro');
    expect(intro?.textContent).toBe(
        'Include means a show must have at least one of your included genres. Exclude hides any show that has it. Leave the rest as Any.',
    );
    expect(intro?.querySelectorAll('strong')).toHaveLength(2);
    expect(screen.getByLabelText('Search genres')).toBeTruthy();
});

it('counts included and excluded in the footer', async () => {
    render(<Genres />);
    await ready();
    expect(screen.getByText('0 included · 0 excluded')).toBeTruthy();
    await userEvent.click(radio('Include', 'Drama'));
    await userEvent.click(radio('Exclude', 'Comedy'));
    expect(screen.getByText('1 included · 1 excluded')).toBeTruthy();
});

it('saves to genres, leaves tropes alone, and goes to step 3', async () => {
    await saveSettings({ region: 'US', tropes: { 101: 'include' } });
    render(<Genres />);
    await ready();
    await userEvent.click(radio('Include', 'Drama'));
    await userEvent.click(radio('Exclude', 'Science fiction'));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/3'));
    const settings = await getSettings();
    expect(settings.genres).toEqual({ 301: 'include', 303: 'exclude' });
    expect(settings.tropes).toEqual({ 101: 'include' });
});

it('starts from the saved genres, picks first, ignoring ids the catalogue lacks', async () => {
    await saveSettings({ genres: { 303: 'include', 99999: 'exclude' } });
    render(<Genres />);
    await ready();
    expect(radio('Include', 'Science fiction').checked).toBe(true);
    expect(screen.getAllByRole('radiogroup').map((g) => g.getAttribute('aria-label'))).toEqual([
        'Science fiction',
        'Comedy',
        'Drama',
    ]);
    expect(screen.getByText('1 included · 0 excluded')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/3'));
    expect((await getSettings()).genres).toEqual({ 303: 'include' });
});

it('shows the offline alert and a disabled Continue when nothing is cached', async () => {
    cat.value = new OfflineError();
    render(<Genres />);
    expect(
        await screen.findByText("You're offline, and the show list hasn't downloaded yet. Connect once to finish setup."),
    ).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Step 2 of 5')).toBeTruthy();
});
