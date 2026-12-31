// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { getSettings, saveSettings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { OfflineError } from '../data';
import type { Catalogue } from '../types';
import { Tropes } from './Tropes';

const cat = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadCatalogue: vi.fn(async () => {
        if (cat.value instanceof Error) throw cat.value;
        return { data: cat.value, fromCache: false };
    }),
}));

function twelve(): Catalogue {
    const c = structuredClone(catalogueFixture) as unknown as Catalogue;
    c.terms.tropes = {};
    for (let i = 1; i <= 12; i++) {
        const name = `Trope ${String(i).padStart(2, '0')}`;
        c.terms.tropes[String(200 + i)] = { slug: `t-${i}`, name, category: 'na' };
    }
    c.terms.tropes['213'] = { slug: 'cafe', name: 'Café scenes', category: 'na' };
    delete c.terms.tropes['212'];
    return c;
}

beforeEach(() => {
    closeDb();
    __resetForTests();
    cat.value = structuredClone(catalogueFixture);
    history.replaceState(null, '', '/setup/3');
});
afterEach(cleanup);

const radio = (word: string, trope: string) => screen.getByRole('radio', { name: `${word} ${trope}` }) as HTMLInputElement;
const rows = () => screen.getAllByRole('radiogroup');

it('shows 8 rows then all 12 with Show all tropes', async () => {
    cat.value = twelve();
    render(<Tropes />);
    await screen.findByRole('button', { name: 'Show all tropes' });
    expect(rows()).toHaveLength(8);
    await userEvent.click(screen.getByRole('button', { name: 'Show all tropes' }));
    expect(rows()).toHaveLength(12);
    expect(screen.queryByRole('button', { name: 'Show all tropes' })).toBeNull();
});

it('shows all five fixture tropes with no Show all tropes', async () => {
    render(<Tropes />);
    await screen.findByRole('radiogroup', { name: 'Law enforcement' });
    expect(rows()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Show all tropes' })).toBeNull();
});

it('search filters across all tropes, ignoring accents', async () => {
    cat.value = twelve();
    render(<Tropes />);
    await screen.findByRole('button', { name: 'Show all tropes' });
    await userEvent.type(screen.getByLabelText('Search tropes'), 'cafe');
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole('radiogroup', { name: 'Café scenes' })).toBeTruthy();
});

it('Any is checked by default and Include checks after choosing it', async () => {
    render(<Tropes />);
    await screen.findByRole('radiogroup', { name: 'Law enforcement' });
    expect(radio('Any', 'Law enforcement').checked).toBe(true);
    expect(radio('Include', 'Law enforcement').checked).toBe(false);
    await userEvent.click(radio('Include', 'Law enforcement'));
    expect(radio('Include', 'Law enforcement').checked).toBe(true);
    expect(radio('Any', 'Law enforcement').checked).toBe(false);
    await userEvent.click(radio('Any', 'Law enforcement'));
    expect(radio('Any', 'Law enforcement').checked).toBe(true);
});

it('with nothing picked, says every trope shows and offers to continue with every trope', async () => {
    render(<Tropes />);
    await screen.findByRole('radiogroup', { name: 'Law enforcement' });
    expect(screen.getByText('Showing every trope')).toBeTruthy();
    expect(screen.queryByText('0 included · 0 excluded')).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue with every trope' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
});

it('continuing with every trope saves none and goes to step 4', async () => {
    render(<Tropes />);
    await screen.findByRole('radiogroup', { name: 'Law enforcement' });
    await userEvent.click(screen.getByRole('button', { name: 'Continue with every trope' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/4'));
    expect((await getSettings()).tropes).toEqual({});
});

it('counts included and excluded once anything is picked', async () => {
    render(<Tropes />);
    await screen.findByRole('radiogroup', { name: 'Law enforcement' });
    await userEvent.click(radio('Include', 'Law enforcement'));
    await userEvent.click(radio('Exclude', 'Sex workers'));
    expect(radio('Exclude', 'Sex workers').checked).toBe(true);
    expect(screen.getByText('1 included · 1 excluded')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
});

it('saves the choices, drops Any, and goes to step 4', async () => {
    await saveSettings({ region: 'US' });
    render(<Tropes />);
    await screen.findByRole('radiogroup', { name: 'Law enforcement' });
    await userEvent.click(radio('Include', 'Law enforcement'));
    await userEvent.click(radio('Exclude', 'Sex workers'));
    await userEvent.click(radio('Include', 'Period drama'));
    await userEvent.click(radio('Any', 'Period drama'));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/4'));
    expect((await getSettings()).tropes).toEqual({ 101: 'include', 103: 'exclude' });
});

it('starts from the saved choices, ignoring ids the catalogue lacks', async () => {
    await saveSettings({ tropes: { 101: 'exclude', 99999: 'include' } });
    render(<Tropes />);
    await screen.findByRole('radiogroup', { name: 'Law enforcement' });
    expect(radio('Exclude', 'Law enforcement').checked).toBe(true);
    expect(screen.getByText('0 included · 1 excluded')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/4'));
    expect((await getSettings()).tropes).toEqual({ 101: 'exclude' });
});

it('shows the offline alert when nothing is cached', async () => {
    cat.value = new OfflineError();
    render(<Tropes />);
    const alert = await screen.findByText(
        "You're offline, and the show list hasn't downloaded yet. Connect once to finish setup.",
    );
    expect(alert).toBeTruthy();
});

it('lists saved picks first: included, then excluded, then the rest', async () => {
    await saveSettings({ tropes: { 107: 'exclude', 103: 'include' } });
    render(<Tropes />);
    await screen.findByRole('radiogroup', { name: 'Law enforcement' });
    expect(rows().map((r) => r.getAttribute('aria-label'))).toEqual([
        'Sex workers',
        'Queers died',
        'Coming out stories',
        'Law enforcement',
        'Period drama',
    ]);
});

it('is step 3 of 6', async () => {
    render(<Tropes />);
    await screen.findByRole('radiogroup', { name: 'Law enforcement' });
    expect(screen.getByText('Step 3 of 6')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Choose your tropes' })).toBeTruthy();
    expect(document.querySelector('.lw-app-setup__intro')?.textContent).toBe(
        'Optional. Pick nothing to see every trope. Include means a show must have at least one of your included tropes. Exclude hides any show that has it. Change these any time in Filters.',
    );
});
