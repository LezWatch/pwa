// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { MoveNotice } from './MoveNotice';

vi.mock('./settings/ExportSheet', () => ({
    ExportSheet: ({ onClose, onSaved }: { onClose(): void; onSaved(): void }) => (
        <div role="dialog" aria-label="Export">
            <button onClick={onSaved}>Export</button>
            <button onClick={onClose}>Cancel</button>
        </div>
    ),
}));

afterEach(cleanup);

it('says where the app went, and opens the steps', async () => {
    render(<MoveNotice />);
    expect(screen.getByText(/now lives at lezwatchtv\.app/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'How to move' }));
    const sheet = screen.getByRole('dialog', { name: 'Move to lezwatchtv.app' });
    expect(sheet.querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByRole('link', { name: 'Open lezwatchtv.app' }).getAttribute('href')).toBe('https://lezwatchtv.app/');
});

it('saves a backup from the steps, then comes back with step 1 marked done', async () => {
    render(<MoveNotice />);
    await userEvent.click(screen.getByRole('button', { name: 'How to move' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save a backup' }));
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(screen.getByRole('dialog', { name: 'Move to lezwatchtv.app' })).toBeTruthy();
    expect(screen.getByText(/Your backup file is saved/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save a backup' })).toBeNull();
});

it('cancelling the backup goes back to the steps, not the screen', async () => {
    render(<MoveNotice />);
    await userEvent.click(screen.getByRole('button', { name: 'How to move' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save a backup' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: 'Move to lezwatchtv.app' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save a backup' })).toBeTruthy();
});

it('closes with Not now or Escape, and puts focus back on How to move', async () => {
    render(<MoveNotice />);
    await userEvent.click(screen.getByRole('button', { name: 'How to move' }));
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'How to move' }));

    await userEvent.click(screen.getByRole('button', { name: 'How to move' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
});
