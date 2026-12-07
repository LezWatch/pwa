// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SetupStep } from '../router';
import { Setup } from './Setup';

vi.mock('../setup/Region', () => ({ Region: () => <p>Region</p> }));
vi.mock('../setup/Genres', () => ({ Genres: () => <p>Genres</p> }));
vi.mock('../setup/Tropes', () => ({ Tropes: () => <p>Tropes</p> }));
vi.mock('../setup/Safety', () => ({ Safety: () => <p>Safety</p> }));
vi.mock('../setup/Stars', () => ({ Stars: () => <p>Stars</p> }));

afterEach(cleanup);

it.each<[SetupStep, string]>([
    [1, 'Region'],
    [2, 'Genres'],
    [3, 'Tropes'],
    [4, 'Safety'],
    [5, 'Stars'],
])('step %i is %s', (step, screenName) => {
    render(<Setup step={step} />);
    expect(screen.getByText(screenName)).toBeTruthy();
});
