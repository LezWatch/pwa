// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { StoreWipedError } from '../../store';
import { ReportContext } from '../errors';
import { ExportSheet } from './ExportSheet';

const exporting = vi.hoisted(() => ({ error: null as Error | null }));
vi.mock('../../store', async (orig) => {
    const real = await orig<typeof import('../../store')>();
    return {
        ...real,
        exportBackup: vi.fn(async (p: string) => {
            if (exporting.error) throw exporting.error;
            return real.exportBackup(p);
        }),
    };
});

afterEach(() => {
    cleanup();
    exporting.error = null;
});

it('hands an error that is not a backup error to the reporter, so a wiped store reloads', async () => {
    exporting.error = new StoreWipedError();
    const report = vi.fn();
    const onSaved = vi.fn();
    render(
        <ReportContext.Provider value={report}>
            <ExportSheet onClose={() => {}} onSaved={onSaved} />
        </ReportContext.Provider>,
    );
    await userEvent.type(screen.getByLabelText('Passphrase'), 'correct horse');
    await userEvent.type(screen.getByLabelText('Confirm passphrase'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith(exporting.error));
    expect(onSaved).not.toHaveBeenCalled();
});

it('warns that the backup file holds the rating key', () => {
    render(<ExportSheet onClose={() => {}} onSaved={() => {}} />);
    expect(screen.getByText(/this file also holds your rating key/)).toBeTruthy();
});
