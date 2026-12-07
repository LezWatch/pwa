// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, type Settings } from '../../store';
import type { Availability, Catalogue } from '../types';
import { FilterSheet, nextTrope } from './FilterSheet';

afterEach(cleanup);

const catalogue = catalogueFixture as unknown as Catalogue;
const availability = availabilityFixture as unknown as Availability;
const base: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: ['netflix'] };

function setup(settings: Settings = base, onApply: (d: Settings) => Promise<void> = async () => {}) {
    const apply = vi.fn(onApply);
    const close = vi.fn();
    render(
        <FilterSheet catalogue={catalogue} availability={availability} settings={settings} onApply={apply} onClose={close} />,
    );
    return { apply, close };
}
const applyBtn = () => screen.getByRole('button', { name: /^Show \d+ Shows?$/ }) as HTMLButtonElement;
const trope = (re: RegExp) => screen.getByRole('button', { name: re });

it('cycles any -> include -> exclude -> any', () => {
    expect(nextTrope(undefined)).toBe('include');
    expect(nextTrope('include')).toBe('exclude');
    expect(nextTrope('exclude')).toBeUndefined();
});

it('counts live in the apply label', async () => {
    setup();
    expect(applyBtn().textContent).toBe('Show 2 Shows');
    await userEvent.click(screen.getByRole('switch', { name: /queer character dies/ }));
    expect(applyBtn().textContent).toBe('Show 3 Shows');
});

it('cycles a trope chip and keeps the order', async () => {
    setup();
    const order = () => screen.getAllByRole('button', { name: /, (any|included|excluded)$/ }).map((b) => b.textContent);
    const before = order();
    const chip = () => trope(/^Sex workers, /);
    expect(trope(/^Sex workers, any$/)).toBeTruthy();
    await userEvent.click(chip());
    expect(trope(/^Sex workers, included$/)).toBeTruthy();
    await userEvent.click(chip());
    expect(trope(/^Sex workers, excluded$/)).toBeTruthy();
    await userEvent.click(chip());
    expect(trope(/^Sex workers, any$/)).toBeTruthy();
    expect(order().map((t) => t?.replace(/^[✓✕]/, ''))).toEqual(before.map((t) => t?.replace(/^[✓✕]/, '')));
});

it('puts included and excluded tropes first, once', () => {
    setup({ ...base, tropes: { 107: 'include', 102: 'exclude' } });
    const names = screen.getAllByRole('button', { name: /, (any|included|excluded)$/ }).map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(names[0]).toMatch(/^Queers died, included/);
    expect(names[1]).toMatch(/^Period drama, excluded/);
});

it('disables the tier chips while only-starred is off, and enables them when on', async () => {
    setup();
    const gold = screen.getByRole('button', { name: /Gold/ });
    expect(gold.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(gold);
    expect(gold.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(screen.getByRole('switch', { name: 'Only show starred shows' }));
    expect(gold.getAttribute('aria-disabled')).toBeNull();
    await userEvent.click(gold);
    expect(gold.getAttribute('aria-pressed')).toBe('false');
});

it('disables apply with a hint when no tier is picked', async () => {
    setup({ ...base, starsOnly: true, starTiers: ['gold'] });
    await userEvent.click(screen.getByRole('button', { name: /Gold/ }));
    expect(applyBtn().disabled).toBe(true);
    expect(screen.getByText('Pick at least one star, or turn this off.')).toBeTruthy();
});

it('resets to defaults but keeps region and services, calling neither callback', async () => {
    const { apply, close } = setup({ ...base, hideQueerDeath: false, triggers: 'hide-any', tropes: { 101: 'include' } });
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(applyBtn().textContent).toBe('Show 2 Shows');
    expect((screen.getByRole('radio', { name: 'Show all warnings' }) as HTMLInputElement).checked).toBe(true);
    expect(trope(/^Law enforcement, any$/)).toBeTruthy();
    expect(apply).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
});

it('changes the trigger setting and its help text', async () => {
    setup();
    await userEvent.click(screen.getByRole('radio', { name: 'Hide High warnings' }));
    expect(screen.getByText(/Hiding shows with High warnings/)).toBeTruthy();
});

it('closes on Escape and on the close button without applying', async () => {
    const { apply, close } = setup();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Close filters' }));
    expect(close).toHaveBeenCalledTimes(2);
    expect(apply).not.toHaveBeenCalled();
});

it('applies once with the draft, even on a double click', async () => {
    let release: () => void = () => {};
    const { apply } = setup(base, () => new Promise<void>((r) => (release = r)));
    await userEvent.dblClick(applyBtn());
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(base);
    release();
});

it('drops trope ids the catalogue no longer has when it applies, as setup does', async () => {
    const { apply } = setup({ ...base, tropes: { 101: 'include', 99999: 'exclude' } });
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledWith({ ...base, tropes: { 101: 'include' } });
});

it('drops genre ids the catalogue no longer has when it applies', async () => {
    const { apply } = setup({ ...base, genres: { 301: 'include', 99999: 'exclude' } });
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledWith({ ...base, genres: { 301: 'include' } });
});

it('saves the Black-star switch off when the catalogue has no Black-star shows', async () => {
    const none = { ...catalogue, shows: catalogue.shows.filter((s) => s.star !== 'anti') };
    const apply = vi.fn(async () => {});
    render(
        <FilterSheet catalogue={none} availability={availability} settings={{ ...base, showAnti: true }} onApply={apply} onClose={() => {}} />,
    );
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledWith({ ...base, showAnti: false });
});

it('keeps the Black-star switch on when the catalogue has Black-star shows', async () => {
    const { apply } = setup({ ...base, showAnti: true });
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledWith({ ...base, showAnti: true });
});

it('lets the person try again when apply rejects', async () => {
    const { apply } = setup(base, async () => {
        throw new Error('nope');
    });
    await userEvent.click(applyBtn());
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledTimes(2);
});

it('describes the Black-star switch only when none exist', () => {
    setup();
    // The fixture has an anti show, so no description.
    expect(screen.queryByText('None right now')).toBeNull();
    cleanup();
    const none = { ...catalogue, shows: catalogue.shows.filter((s) => s.star !== 'anti') };
    render(<FilterSheet catalogue={none} availability={availability} settings={base} onApply={async () => {}} onClose={() => {}} />);
    expect(screen.getByText('None right now')).toBeTruthy();
});

it('focuses the heading and wraps Tab inside the panel', async () => {
    setup();
    const heading = screen.getByRole('heading', { name: 'Filters' });
    expect(document.activeElement).toBe(heading);
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(heading);
});

it('wraps Tab from the last control to the first', async () => {
    setup();
    const dialog = screen.getByRole('dialog');
    applyBtn().focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reset' }));
    expect(dialog.contains(document.activeElement)).toBe(true);
});

it('wraps Shift+Tab from the first control to the last', async () => {
    setup();
    const dialog = screen.getByRole('dialog');
    screen.getByRole('button', { name: 'Reset' }).focus();
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(applyBtn());
    expect(dialog.contains(document.activeElement)).toBe(true);
});

const panelEl = () => screen.getByRole('heading', { name: 'Filters' }).closest<HTMLElement>('.lw-app-sheet__panel')!;
const grip = () => panelEl().querySelector<HTMLElement>('.lw-app-filters__grip')!;
const drag = (from: number, to: number, end: 'pointerUp' | 'pointerCancel' = 'pointerUp') => {
    fireEvent.pointerDown(grip(), { pointerId: 1, clientY: from, isPrimary: true });
    fireEvent.pointerMove(grip(), { pointerId: 1, clientY: to });
    fireEvent[end](grip(), { pointerId: 1, clientY: to });
};

it('shows a drag handle at the top, hidden from screen readers and out of the tab order', () => {
    setup();
    const top = panelEl().firstElementChild!;
    expect(top).toBe(grip());
    expect(top.getAttribute('aria-hidden')).toBe('true');
    expect(top.querySelector('.lw-app-filters__handle')).not.toBeNull();
    expect(top.matches('button, [tabindex]')).toBe(false);
    expect(top.querySelector('button, input, [tabindex]')).toBeNull();
});

it('closes without applying when the handle is dragged down far enough', () => {
    const { apply, close } = setup();
    drag(100, 220);
    expect(close).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
});

it('follows the finger down, then snaps back on a short drag', () => {
    const { close } = setup();
    fireEvent.pointerDown(grip(), { pointerId: 1, clientY: 100, isPrimary: true });
    fireEvent.pointerMove(grip(), { pointerId: 1, clientY: 130 });
    expect(panelEl().style.transform).toBe('translateY(30px)');
    fireEvent.pointerUp(grip(), { pointerId: 1, clientY: 130 });
    expect(close).not.toHaveBeenCalled();
    expect(panelEl().style.transform).toBe('');
});

it('never moves the panel up, and an upward drag does not close', () => {
    const { close } = setup();
    fireEvent.pointerDown(grip(), { pointerId: 1, clientY: 300, isPrimary: true });
    fireEvent.pointerMove(grip(), { pointerId: 1, clientY: 100 });
    expect(panelEl().style.transform).toBe('translateY(0px)');
    fireEvent.pointerUp(grip(), { pointerId: 1, clientY: 100 });
    expect(close).not.toHaveBeenCalled();
});

it('does not close when the drag is cancelled', () => {
    const { close } = setup();
    drag(100, 300, 'pointerCancel');
    expect(close).not.toHaveBeenCalled();
    expect(panelEl().style.transform).toBe('');
});

it('ignores moves that did not start on the handle', () => {
    const { close } = setup();
    fireEvent.pointerMove(grip(), { pointerId: 1, clientY: 400 });
    fireEvent.pointerUp(grip(), { pointerId: 1, clientY: 400 });
    expect(close).not.toHaveBeenCalled();
    expect(panelEl().style.transform).toBe('');
});

it('shows a check on a pressed tier chip, not on an unpressed one', async () => {
    setup({ ...base, starsOnly: true, starTiers: ['gold'] });
    const gold = screen.getByRole('button', { name: /Gold/ });
    const silver = screen.getByRole('button', { name: /Silver/ });
    expect(gold.textContent).toContain('✓');
    expect(silver.textContent).not.toContain('✓');
    await userEvent.click(silver);
    expect(silver.textContent).toContain('✓');
});

it('groups the Stars controls under their heading', () => {
    setup();
    const stars = screen.getByRole('group', { name: 'Stars' });
    expect(within(stars).getByRole('switch', { name: 'Only show starred shows' })).toBeTruthy();
    expect(within(stars).getByRole('button', { name: /Gold/ })).toBeTruthy();
});

it('groups the on-air switch under List order, on by default', () => {
    setup();
    const order = screen.getByRole('group', { name: 'List order' });
    const sw = within(order).getByRole('switch', { name: 'Show on-air first' });
    expect(sw.getAttribute('aria-checked')).toBe('true');
});

it('applies the on-air switch off', async () => {
    const { apply } = setup();
    const sw = screen.getByRole('switch', { name: 'Show on-air first' });
    await userEvent.click(sw);
    expect(sw.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ onAirFirst: false }));
});

it('Reset turns the on-air switch back on', async () => {
    setup({ ...base, onAirFirst: false });
    const sw = screen.getByRole('switch', { name: 'Show on-air first' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(sw.getAttribute('aria-checked')).toBe('true');
});
