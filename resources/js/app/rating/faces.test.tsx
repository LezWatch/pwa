// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { FACES, faceOf, vibeOf } from './faces';

afterEach(cleanup);

it('lists the five faces in value order with their words', () => {
    expect(FACES.map((f) => [f.value, f.word])).toEqual([
        [1, 'Hate'],
        [2, 'Dislike'],
        [3, 'Meh'],
        [4, 'Like'],
        [5, 'Love'],
    ]);
});

it('finds a face by value', () => {
    expect(faceOf(4).word).toBe('Like');
});

it('rounds the average to the nearest face, .5 up', () => {
    expect(vibeOf(4.49).word).toBe('Like');
    expect(vibeOf(4.5).word).toBe('Love');
    expect(vibeOf(2.5).word).toBe('Meh');
    expect(vibeOf(1).word).toBe('Hate');
});

it('clamps out-of-range averages and treats NaN as Meh', () => {
    expect(vibeOf(0.4).word).toBe('Hate');
    expect(vibeOf(5.6).word).toBe('Love');
    expect(vibeOf(Number.NaN).word).toBe('Meh');
});

it('draws each face as a hidden, filled 16px SVG', () => {
    for (const { Icon } of FACES) {
        const { container, unmount } = render(<Icon />);
        const svg = container.querySelector('svg')!;
        expect(svg.getAttribute('viewBox')).toBe('0 0 16 16');
        expect(svg.getAttribute('fill')).toBe('currentColor');
        expect(svg.getAttribute('aria-hidden')).toBe('true');
        expect(svg.querySelectorAll('path').length).toBeGreaterThan(0);
        unmount();
    }
});
