// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Term } from '../types';
import { TermList, type TermChoices } from './TermList';

afterEach(cleanup);

/** Genre 01 to Genre 12, plus Café, so there's more than one screen's worth. */
function dictionary(): Record<string, Term> {
    const d: Record<string, Term> = {};
    for (let i = 1; i <= 12; i++) d[String(300 + i)] = { slug: `g-${i}`, name: `Genre ${String(i).padStart(2, '0')}` };
    d['399'] = { slug: 'cafe', name: 'Café' };
    return d;
}

/** Holds the choices the way a screen would, so the list sees its own changes. */
function Harness({ start = {}, dict = dictionary() }: { start?: TermChoices; dict?: Record<string, Term> }) {
    const [choices, setChoices] = useState<TermChoices>(start);
    return <TermList dictionary={dict} choices={choices} noun="genres" onChange={setChoices} />;
}

const names = () => screen.getAllByRole('radiogroup').map((g) => g.getAttribute('aria-label'));
const radio = (word: string, term: string) => screen.getByRole('radio', { name: `${word} ${term}` }) as HTMLInputElement;

it('shows the first 8 rows, then every row after Show all genres', async () => {
    render(<Harness />);
    expect(names()).toHaveLength(8);
    await userEvent.click(screen.getByRole('button', { name: 'Show all genres' }));
    expect(names()).toHaveLength(13);
    expect(screen.queryByRole('button', { name: 'Show all genres' })).toBeNull();
});

it('has no Show all button when every term fits', () => {
    render(<Harness dict={{ 1: { slug: 'a', name: 'A' }, 2: { slug: 'b', name: 'B' } }} />);
    expect(names()).toEqual(['A', 'B']);
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
});

it('searches by name, ignoring case and accents', async () => {
    render(<Harness />);
    await userEvent.type(screen.getByLabelText('Search genres'), 'CAFE');
    expect(names()).toEqual(['Café']);
});

it('shows every match while searching, past the first 8', async () => {
    render(<Harness />);
    await userEvent.type(screen.getByLabelText('Search genres'), 'genre');
    expect(names()).toHaveLength(12);
    expect(screen.queryByRole('button', { name: 'Show all genres' })).toBeNull();
    await userEvent.clear(screen.getByLabelText('Search genres'));
    expect(names()).toHaveLength(8);
});

it('puts included, then excluded, then the rest first, each by name', () => {
    render(<Harness start={{ 312: 'exclude', 310: 'include', 305: 'exclude', 399: 'include' }} />);
    expect(names().slice(0, 6)).toEqual(['Café', 'Genre 10', 'Genre 05', 'Genre 12', 'Genre 01', 'Genre 02']);
});

it('keeps its order while on screen, and picks come first next time', async () => {
    const { unmount } = render(<Harness />);
    const before = names();
    await userEvent.click(radio('Include', 'Genre 06'));
    await userEvent.click(radio('Exclude', 'Genre 05'));
    expect(names()).toEqual(before);
    unmount();

    render(<Harness start={{ 306: 'include', 305: 'exclude' }} />);
    expect(names().slice(0, 3)).toEqual(['Genre 06', 'Genre 05', 'Café']);
});

it('sends the whole choices to onChange, dropping Any', async () => {
    const onChange = vi.fn();
    render(<TermList dictionary={dictionary()} choices={{ 301: 'include', 302: 'exclude' }} noun="genres" onChange={onChange} />);
    await userEvent.click(radio('Any', 'Genre 01'));
    expect(onChange).toHaveBeenLastCalledWith({ 302: 'exclude' });
    await userEvent.click(radio('Include', 'Genre 03'));
    expect(onChange).toHaveBeenLastCalledWith({ 301: 'include', 302: 'exclude', 303: 'include' });
});

it('names its search and button after the noun', () => {
    const d = dictionary();
    render(<TermList dictionary={d} choices={{}} noun="tropes" onChange={() => {}} />);
    expect(screen.getByLabelText('Search tropes')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show all tropes' })).toBeTruthy();
});
