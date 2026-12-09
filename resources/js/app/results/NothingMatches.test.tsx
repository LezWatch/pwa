// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { NothingMatches } from './NothingMatches';
import type { Empty, Suggestion } from './suggest';

afterEach(cleanup);

const services: Suggestion = { kind: 'services', label: 'Add more streaming services', added: 4 };
const patch: Suggestion = { kind: 'patch', label: 'Show all warnings', patch: { triggers: 'show-all' }, added: 2 };

function setup(empty: Empty) {
    const onSuggestion = vi.fn();
    const onReset = vi.fn();
    render(<NothingMatches empty={empty} regionName="Canada" onSuggestion={onSuggestion} onReset={onReset} />);
    return { onSuggestion, onReset };
}

it('explains the included reason for tropes', () => {
    setup({ reason: 'included', included: 'tropes', suggestions: [] });
    expect(screen.getByRole('heading', { level: 2, name: 'No shows match yet' })).toBeTruthy();
    expect(
        screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'A show needs at least one of your included tropes, and every other filter has to fit too. Loosen one and your list will grow.'),
    ).toBeTruthy();
    expect(screen.getByText('at least one').tagName).toBe('STRONG');
});

it.each([
    ['genres', 'A show needs at least one of your included genres, and every other filter has to fit too. Loosen one and your list will grow.'],
    ['both', 'A show needs at least one of your included genres and one of your included tropes, and every other filter has to fit too. Loosen one and your list will grow.'],
] as const)('names the lists with includes: %s', (included, text) => {
    setup({ reason: 'included', included, suggestions: [] });
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === text)).toBeTruthy();
});

it('explains the filters reason', () => {
    setup({ reason: 'filters', suggestions: [] });
    expect(screen.getByText("No show on your services fits every filter you've set. Loosen one and your list will grow.")).toBeTruthy();
});

it('points to the death switch in the Hiding line when only it hides the shows', () => {
    setup({ reason: 'queer-death', suggestions: [] });
    expect(
        screen.getByText(
            'Every show that fits your other filters has a queer character who dies. Open "Hiding" above and turn off "Hide shows where a queer character dies" to see them.',
        ),
    ).toBeTruthy();
    expect(screen.queryByText(/Loosen one/)).toBeNull();
});

it('names the region when no shows are on the services', () => {
    setup({ reason: 'no-shows-on-services', suggestions: [] });
    expect(screen.getByText("We don't know of any shows on your services in Canada yet. Try adding another service.")).toBeTruthy();
});

it('renders suggestions in order and passes the suggestion back', async () => {
    const { onSuggestion } = setup({ reason: 'filters', suggestions: [services, patch] });
    const buttons = screen.getAllByRole('button').filter((b) => b.textContent !== 'Reset all filters');
    expect(buttons.map((b) => b.textContent)).toEqual(['Add more streaming services', 'Show all warnings']);
    await userEvent.click(buttons[1]);
    expect(onSuggestion).toHaveBeenCalledWith(patch);
});

it('resets all filters', async () => {
    const { onReset } = setup({ reason: 'filters', suggestions: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Reset all filters' }));
    expect(onReset).toHaveBeenCalledOnce();
});
