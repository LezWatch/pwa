// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ViewerScore } from './ViewerScore';

afterEach(cleanup);

it('says there are not enough ratings yet with no score', () => {
    render(<ViewerScore score={null} />);
    const card = screen.getByRole('region', { name: 'Viewer score' });
    expect(card.textContent).toContain('Not enough ratings yet');
    expect(card.textContent).toContain('A score shows once more people have rated this show.');
});

it('shows the average out of 5 and the count once there is a score', () => {
    render(<ViewerScore score={{ average: 4.2, count: 312 }} />);
    const card = screen.getByRole('region', { name: 'Viewer score' });
    expect(card.textContent).toContain('4.2 / 5');
    expect(card.textContent).toContain('312 ratings');
    expect(card.textContent).not.toContain('Not enough ratings yet');
});

it('rounds to one decimal, keeps a trailing zero, and says "1 rating"', () => {
    render(<ViewerScore score={{ average: 4, count: 1 }} />);
    const card = screen.getByRole('region', { name: 'Viewer score' });
    expect(card.textContent).toContain('4.0 / 5');
    expect(card.textContent).toContain('1 rating');
    expect(card.textContent).not.toContain('1 ratings');
});

it('groups large counts', () => {
    render(<ViewerScore score={{ average: 3.86, count: 12345 }} />);
    expect(screen.getByRole('region', { name: 'Viewer score' }).textContent).toContain('3.9 / 5');
    expect(screen.getByRole('region', { name: 'Viewer score' }).textContent).toContain('12,345 ratings');
});

it('draws an inline stroke icon, hidden from screen readers, and no stars or hearts', () => {
    render(<ViewerScore score={{ average: 4.2, count: 312 }} />);
    const card = screen.getByRole('region', { name: 'Viewer score' });
    const svg = card.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('fill')).toBe('none');
    expect(svg?.getAttribute('stroke')).toBe('currentColor');
    expect(card.textContent).not.toMatch(/star|heart|[★☆♥♡]/i);
});
