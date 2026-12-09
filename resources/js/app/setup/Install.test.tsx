// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { Install } from './Install';

afterEach(cleanup);

function promptEvent(outcome: 'accepted' | 'dismissed') {
    const e = new Event('beforeinstallprompt') as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: typeof outcome }>;
    };
    e.prompt = vi.fn(async () => {});
    e.userChoice = Promise.resolve({ outcome });
    return e;
}

const heading = () => screen.getByRole('heading', { level: 1, name: 'Install the app to save your progress' });

it('gives iOS the Share steps and says why it comes first', () => {
    render(<Install offer="ios" onDone={() => {}} />);
    expect(heading()).toBeTruthy();
    expect(screen.getByText(/Tap Share/)).toBeTruthy();
    expect(screen.getByText(/Add to Home Screen/)).toBeTruthy();
    expect(screen.getByText(/won't carry over to the Home Screen app/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Install LezWatch.TV' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Skip' }).className).toContain('lw-btn--solid');
});

it('moves focus to the heading when it appears', () => {
    render(<Install offer="ios" onDone={() => {}} />);
    expect(document.activeElement).toBe(heading());
});

it('Skip calls onDone', async () => {
    const onDone = vi.fn();
    render(<Install offer="ios" onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onDone).toHaveBeenCalledTimes(1);
});

it('shows the menu steps until the prompt arrives, then Install, which calls the prompt', async () => {
    const onDone = vi.fn();
    render(<Install offer="prompt" onDone={onDone} />);
    expect(screen.getByText(/browser's menu/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Install LezWatch.TV' })).toBeNull();

    const e = promptEvent('accepted');
    act(() => {
        window.dispatchEvent(e);
    });
    expect(screen.queryByText(/browser's menu/)).toBeNull();
    // Install is the main action now, so Skip steps back to an outline button.
    expect(screen.getByRole('button', { name: 'Skip' }).className).toContain('lw-btn--outline');
    await userEvent.click(screen.getByRole('button', { name: 'Install LezWatch.TV' }));
    expect(e.prompt).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
});

it('goes on to Region when the person turns the prompt down', async () => {
    const onDone = vi.fn();
    render(<Install offer="prompt" onDone={onDone} />);
    act(() => {
        window.dispatchEvent(promptEvent('dismissed'));
    });
    await userEvent.click(screen.getByRole('button', { name: 'Install LezWatch.TV' }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
});

it('goes on to Region even when the prompt throws', async () => {
    const onDone = vi.fn();
    render(<Install offer="prompt" onDone={onDone} />);
    const e = promptEvent('accepted');
    e.prompt = vi.fn(async () => {
        throw new Error('already used');
    });
    act(() => {
        window.dispatchEvent(e);
    });
    await userEvent.click(screen.getByRole('button', { name: 'Install LezWatch.TV' }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
});

it('shows no step progress, since it comes before step 1', () => {
    render(<Install offer="ios" onDone={() => {}} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
});
