// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChoiceCard } from './ChoiceCard';
import { Progress } from './Progress';
import { Switch } from './Switch';
import { ToggleTile } from './ToggleTile';
import { TriState } from './TriState';

afterEach(cleanup);

it('ToggleTile toggles aria-pressed and is named by its label', async () => {
    function Harness() {
        const [on, setOn] = useState(false);
        return <ToggleTile mark="N" label="Netflix" pressed={on} onToggle={() => setOn(!on)} />;
    }
    render(<Harness />);
    const tile = screen.getByRole('button', { name: 'Netflix' });
    expect(tile.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(tile);
    expect(tile.getAttribute('aria-pressed')).toBe('true');
});

it('TriState offers three named radios and reports the choice', async () => {
    const onChange = vi.fn();
    render(<TriState name="t" label="X" value="any" onChange={onChange} />);
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'Exclude X' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Any X' })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Include X' }));
    expect(onChange).toHaveBeenCalledWith('include');
});

it('Switch ignores clicks when disabled and flags aria-disabled', async () => {
    const onChange = vi.fn();
    render(<Switch label="Hide" checked={false} disabled onChange={onChange} />);
    const sw = screen.getByRole('switch', { name: 'Hide' });
    expect(sw.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(sw);
    expect(onChange).not.toHaveBeenCalled();
});

it('Switch reports the next value when enabled', async () => {
    const onChange = vi.fn();
    render(<Switch label="Hide" checked={false} onChange={onChange} />);
    await userEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledWith(true);
});

it('Progress shows the step as text and as a progressbar', () => {
    render(<Progress step={2} />);
    expect(screen.getByText('Step 2 of 5')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2');
});

it('ChoiceCard disables its native input', () => {
    render(<ChoiceCard type="radio" name="g" label="Mild" checked={false} disabled onChange={() => {}} />);
    expect((screen.getByRole('radio', { name: 'Mild' }) as HTMLInputElement).disabled).toBe(true);
});
