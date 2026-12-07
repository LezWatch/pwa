// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getSettings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { Safety } from './Safety';

beforeEach(() => {
    closeDb();
    __resetForTests();
    history.replaceState(null, '', '/setup/4');
});
afterEach(cleanup);

const death = () => screen.getByRole('switch', { name: /Hide shows where a queer character dies/ });

it('starts with the death switch on and Show all shows chosen', async () => {
    render(<Safety />);
    await screen.findByRole('switch', { name: /Hide shows where a queer character dies/ });
    expect(death().getAttribute('aria-checked')).toBe('true');
    expect((screen.getByRole('radio', { name: 'Show all shows' }) as HTMLInputElement).checked).toBe(true);
});

it('has the four drawn radio labels', async () => {
    render(<Safety />);
    await screen.findByRole('radio', { name: 'Show all shows' });
    const labels = screen.getAllByRole('radio').map((r) => r.closest('label')?.textContent);
    expect(labels).toEqual([
        'Show all shows',
        'Hide shows with High warnings',
        'Hide shows with Medium or High warnings',
        'Hide shows with any warning',
    ]);
});

it('shows the unrated alert text exactly', async () => {
    render(<Safety />);
    await screen.findByRole('radio', { name: 'Show all shows' });
    expect(screen.getByText('Unrated shows always appear:')).toBeTruthy();
    expect(
        screen.getByText(
            `Not every show has a warning. Those show no warning at all, which doesn't mean no triggers.`,
        ),
    ).toBeTruthy();
});

it('saves the choices and goes to step 5', async () => {
    render(<Safety />);
    await screen.findByRole('radio', { name: 'Show all shows' });
    await userEvent.click(death());
    await userEvent.click(screen.getByRole('radio', { name: 'Hide shows with Medium or High warnings' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await vi.waitFor(() => expect(location.pathname).toBe('/setup/5'));
    const s = await getSettings();
    expect(s.triggers).toBe('hide-med-high');
    expect(s.hideQueerDeath).toBe(false);
});

it('is step 4 of 5', async () => {
    render(<Safety />);
    expect(await screen.findByText('Step 4 of 5')).toBeTruthy();
});
