// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { getSettings, saveSettings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import type { Catalogue } from '../types';
import { STAR_DESCRIPTIONS } from './finish';
import { Stars } from './Stars';

const cat = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadCatalogue: vi.fn(async () => ({ data: cat.value, fromCache: false })),
}));
const persist = vi.hoisted(() => ({ fn: vi.fn(async () => true) }));
vi.mock('../../store', async (orig) => ({
    ...(await orig<typeof import('../../store')>()),
    requestPersistence: persist.fn,
}));

function withoutAnti(): Catalogue {
    const c = structuredClone(catalogueFixture) as unknown as Catalogue;
    for (const s of c.shows) if (s.star === 'anti') s.star = null;
    return c;
}

beforeEach(() => {
    closeDb();
    __resetForTests();
    cat.value = structuredClone(catalogueFixture);
    history.replaceState(null, '', '/setup/6');
});
afterEach(cleanup);

const starred = async () => screen.findByRole('switch', { name: /Only show starred shows/ });
const tier = (n: string) => screen.getByRole('checkbox', { name: new RegExp(n) }) as HTMLInputElement;
const anti = () => screen.getByRole('switch', { name: /Show Black-star shows/ });
const show = () => screen.getByRole('button', { name: 'Show My List' }) as HTMLButtonElement;

it('starts off with the three tiers disabled and ticked', async () => {
    render(<Stars />);
    expect((await starred()).getAttribute('aria-checked')).toBe('false');
    for (const n of ['Gold', 'Silver', 'Bronze']) {
        expect(tier(n).getAttribute('aria-disabled')).toBe('true');
        expect(tier(n).checked).toBe(true);
    }
    await userEvent.click(await starred());
    expect(tier('Gold').getAttribute('aria-disabled')).toBeNull();
});

it('starts from the saved tiers', async () => {
    await saveSettings({ starsOnly: true, starTiers: ['silver'] });
    render(<Stars />);
    await starred();
    expect(tier('Gold').checked).toBe(false);
    expect(tier('Silver').checked).toBe(true);
    expect(tier('Bronze').checked).toBe(false);
});

it('disables Show My List with no tier and shows the hint', async () => {
    await saveSettings({ starsOnly: true });
    render(<Stars />);
    await starred();
    for (const n of ['Gold', 'Silver', 'Bronze']) await userEvent.click(tier(n));
    expect(show().disabled).toBe(true);
    expect(screen.getByText('Pick at least one star, or turn this off.')).toBeTruthy();
    await userEvent.click(await starred());
    expect(show().disabled).toBe(false);
});

it('shows the four descriptions', async () => {
    render(<Stars />);
    await starred();
    for (const text of Object.values(STAR_DESCRIPTIONS)) {
        expect(screen.getByText(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy();
    }
});

it('disables the Black-star switch when no anti show exists', async () => {
    cat.value = withoutAnti();
    render(<Stars />);
    await starred();
    expect(anti().getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText(/None right now\. Once any exist/)).toBeTruthy();
});

it('enables the Black-star switch when an anti show exists', async () => {
    render(<Stars />);
    await starred();
    expect(anti().getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByText(/None right now/)).toBeNull();
    await userEvent.click(anti());
    expect(anti().getAttribute('aria-checked')).toBe('true');
});

it('saves setupComplete and lands on Home', async () => {
    render(<Stars />);
    await userEvent.click(await starred());
    await userEvent.click(show());
    await vi.waitFor(() => expect(location.pathname).toBe('/'));
    const s = await getSettings();
    expect(s.setupComplete).toBe(true);
    expect(s.starsOnly).toBe(true);
    expect(persist.fn).toHaveBeenCalledTimes(1);
});

it('never mentions hearts', async () => {
    const { container } = render(<Stars />);
    await starred();
    expect(container.textContent?.toLowerCase()).not.toContain('heart');
    expect(container.innerHTML.toLowerCase()).not.toContain('heart');
    expect(container.textContent).not.toMatch(/[♥❤♡]/);
});

it('is step 6 of 6', async () => {
    render(<Stars />);
    await starred();
    expect(screen.getByText('Step 6 of 6')).toBeTruthy();
});

it('says leaving it off shows everything, and where to change it later', async () => {
    render(<Stars />);
    await starred();
    expect(document.querySelector('.lw-app-setup__intro')?.textContent).toBe(
        'Stars mark standout shows. Leave this off to see everything, starred or not. Change this any time in Filters.',
    );
});
