// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { __usageRecordForTests } from '../../store/usage';
import { version } from '../../../../package.json';
import source from '../content/help.md?raw';
import { parseSections } from '../content/markdown';
import { FEEDBACK_URL, Help } from './Help';

beforeEach(() => history.replaceState(null, '', '/help'));
afterEach(cleanup);

const SECTIONS = parseSections(source).map((s) => s.heading);

it('has one h1, Help, and a h2 per section of help.md, in order', () => {
    render(<Help />);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Help']);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(SECTIONS);
    // Each section is a region named by its heading, so a screen reader can jump between them.
    for (const name of SECTIONS) expect(screen.getByRole('region', { name })).toBeTruthy();
});

it('takes no focus on its own: the page opens at the top, like Settings', () => {
    render(<Help />);
    expect(document.activeElement).toBe(document.body);
});

it('the feedback link opens the LezWatch.TV form in the browser, and says so', () => {
    render(<Help />);
    const feedback = within(screen.getByRole('region', { name: SECTIONS.at(-1) }));
    const link = feedback.getByRole('link', { name: 'Send feedback (opens in a new tab)' });
    expect(link.getAttribute('href')).toBe('https://lezwatchtv.com/web-apps/#feedback');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(feedback.getByText(/your name and email are optional/)).toBeTruthy();
});

it('the feedback link carries nothing from the phone, and the version is shown to copy instead', () => {
    const url = new URL(FEEDBACK_URL);
    expect(url.search).toBe('');
    // Only the fixed anchor for the form on that page, never anything from the phone.
    expect(url.hash).toBe('#feedback');
    render(<Help />);
    const feedback = within(screen.getByRole('region', { name: SECTIONS.at(-1) }));
    expect(feedback.getByText(`App version ${version}`)).toBeTruthy();
});

it('the privacy notes link opens in the browser too', () => {
    render(<Help />);
    const link = screen.getByRole('link', { name: 'The full privacy notes (opens in a new tab)' });
    expect(link.getAttribute('href')).toBe('https://lezwatchtv.com/web-apps/privacy/');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
});

it('the code link opens the LezWatch/pwa repository in the browser', () => {
    render(<Help />);
    const link = screen.getByRole('link', { name: /^LezWatch\/pwa/ });
    expect(link.getAttribute('href')).toBe('https://github.com/LezWatch/pwa');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
});

it('credits TMDB and JustWatch for availability, like setup does, and both open in the browser', () => {
    render(<Help />);
    const tmdb = screen.getByRole('link', { name: /^TMDB/ });
    const justwatch = screen.getByRole('link', { name: /^JustWatch/ });
    expect(tmdb.getAttribute('href')).toBe('https://www.themoviedb.org/');
    expect(justwatch.getAttribute('href')).toBe('https://www.justwatch.com/');
    for (const link of [tmdb, justwatch]) {
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
});

it('has the nav with Help current, and Tab reaches the feedback link before the nav', async () => {
    render(<Help />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Help' }).getAttribute('aria-current')).toBe('page');
    // The page's links in reading order: the credits, the privacy notes, the code, the feedback form, then the button.
    await userEvent.tab();
    expect(document.activeElement?.getAttribute('href')).toBe('https://www.themoviedb.org/');
    await userEvent.tab();
    expect(document.activeElement?.getAttribute('href')).toBe('https://www.justwatch.com/');
    await userEvent.tab();
    expect(document.activeElement?.textContent).toContain('The full privacy notes');
    await userEvent.tab();
    expect(document.activeElement?.getAttribute('href')).toBe('https://github.com/LezWatch/pwa');
    await userEvent.tab();
    expect(document.activeElement?.getAttribute('href')).toBe('https://lezwatchtv.com/web-apps/#feedback');
    await userEvent.tab();
    expect(document.activeElement?.textContent).toContain('Send feedback');
    await userEvent.tab();
    expect(document.activeElement).toBe(within(nav).getByRole('link', { name: 'This week' }));
});

it('with usage counts on, opening Help is noted as the help flag', async () => {
    const { closeDb, __resetForTests } = await import('../../store/db');
    const { setUsageCounts } = await import('../../store');
    closeDb();
    __resetForTests();
    await setUsageCounts(true);

    render(<Help />);

    await vi.waitFor(async () => {
        const state = await __usageRecordForTests();
        expect(Object.values(state?.used ?? {}).flat()).toEqual(['help']);
    });
});
