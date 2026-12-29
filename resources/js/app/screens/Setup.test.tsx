// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../../store';
import type { SetupStep } from '../router';
import { Setup } from './Setup';

vi.mock('../setup/Region', () => ({ Region: () => <p>Region</p> }));
vi.mock('../setup/Genres', () => ({ Genres: () => <p>Genres</p> }));
vi.mock('../setup/Tropes', () => ({ Tropes: () => <p>Tropes</p> }));
vi.mock('../setup/Loved', () => ({ Loved: () => <p>Loved</p> }));
vi.mock('../setup/Safety', () => ({ Safety: () => <p>Safety</p> }));
vi.mock('../setup/Stars', () => ({ Stars: () => <p>Stars</p> }));

const IOS_SAFARI =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const DESKTOP_FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.4; rv:125.0) Gecko/20100101 Firefox/125.0';

const fresh = defaultSettings();
const done = { ...defaultSettings(), setupComplete: true, region: 'US' };
const installScreen = () => screen.queryByRole('heading', { name: 'Install the app to save your progress' });

beforeEach(() => {
    localStorage.clear();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IOS_SAFARI);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (navigator as { standalone?: boolean }).standalone;
});

it.each<[SetupStep, string]>([
    [2, 'Genres'],
    [3, 'Tropes'],
    [4, 'Loved'],
    [5, 'Safety'],
    [6, 'Stars'],
])('step %i is %s', (step, screenName) => {
    render(<Setup step={step} settings={fresh} />);
    expect(screen.getByText(screenName)).toBeTruthy();
});

describe('step 1', () => {
    it('opens with the install screen for someone new, before Region', () => {
        render(<Setup step={1} settings={fresh} />);
        expect(installScreen()).toBeTruthy();
        expect(screen.queryByText('Region')).toBeNull();
    });

    it('Skip goes on to Region and is remembered', async () => {
        render(<Setup step={1} settings={fresh} />);
        await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
        expect(screen.getByText('Region')).toBeTruthy();
        expect(localStorage.getItem('lwtv:install-dismissed')).not.toBeNull();
        cleanup();
        render(<Setup step={1} settings={fresh} />);
        expect(installScreen()).toBeNull();
        expect(screen.getByText('Region')).toBeTruthy();
    });

    it('is Region alone once setup is done', () => {
        render(<Setup step={1} settings={done} />);
        expect(installScreen()).toBeNull();
        expect(screen.getByText('Region')).toBeTruthy();
    });

    it('is Region alone when already installed', () => {
        (navigator as { standalone?: boolean }).standalone = true;
        render(<Setup step={1} settings={fresh} />);
        expect(installScreen()).toBeNull();
        expect(screen.getByText('Region')).toBeTruthy();
    });

    it("is Region alone in a browser that can't install", () => {
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(DESKTOP_FIREFOX);
        render(<Setup step={1} settings={fresh} />);
        expect(installScreen()).toBeNull();
        expect(screen.getByText('Region')).toBeTruthy();
    });
});
