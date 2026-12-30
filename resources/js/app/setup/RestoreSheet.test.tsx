// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import { exportBackup, type BackupError, getSettings, saveSettings, type Settings } from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { reload } from '../reload';
import { Region } from './Region';
import { backupMessage } from './RestoreSheet';

vi.mock('../reload', () => ({ reload: vi.fn() }));
// Real encryption, at the lowest work factor a backup may use, as the store tests do.
// The full 600,000 PBKDF2 rounds, run twice inside a 1s wait, made these tests the first
// to time out on a busy machine. The work factor itself is covered in backup-format.test.ts.
vi.mock('../../store/backup-format', async (orig) => {
    const real = await orig<typeof import('../../store/backup-format')>();
    return {
        ...real,
        encryptBackup: (plain: Parameters<typeof real.encryptBackup>[0], passphrase: string) =>
            real.encryptBackup(plain, passphrase, real.MIN_ITERATIONS),
    };
});
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadAvailability: vi.fn(async () => ({ data: structuredClone(availabilityFixture), fromCache: false })),
}));

const PASS = 'correct horse battery';

beforeEach(() => {
    closeDb();
    __resetForTests();
    vi.mocked(reload).mockClear();
    history.replaceState(null, '', '/setup/1');
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const open = async () => {
    render(<Region />);
    await userEvent.click(await screen.findByRole('button', { name: 'Have a backup? Restore it' }));
};
const fill = async (blob: Blob, passphrase: string) => {
    const file = new File([blob], 'backup.json', { type: 'application/json' });
    await userEvent.upload(screen.getByLabelText('Backup file'), file);
    await userEvent.type(screen.getByLabelText('Passphrase'), passphrase);
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
};

it('shows the restore link only while setup is incomplete', async () => {
    await saveSettings({ setupComplete: true });
    render(<Region />);
    await screen.findByLabelText('Country');
    expect(screen.queryByText('Have a backup? Restore it')).toBeNull();
});

it('opens a sheet with a file input and a passphrase field, focused, and Escape closes it', async () => {
    await open();
    const file = screen.getByLabelText('Backup file') as HTMLInputElement;
    expect(file.type).toBe('file');
    expect((screen.getByLabelText('Passphrase') as HTMLInputElement).type).toBe('password');
    expect(document.activeElement).toBe(file);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
});

it('Cancel closes the sheet', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
});

it('restores a real backup and reloads to /', async () => {
    await saveSettings({ region: 'US', services: ['netflix'], setupComplete: true } as Partial<Settings>);
    const { blob } = await exportBackup(PASS);
    // A phone whose storage came back empty.
    closeDb();
    globalThis.indexedDB = new IDBFactory();
    __resetForTests();
    await open();
    await fill(blob, PASS);
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(location.pathname).toBe('/');
    expect((await getSettings()).region).toBe('US');
});

it('shows the wrong-passphrase message and leaves settings unchanged', async () => {
    await saveSettings({ region: 'US', setupComplete: true } as Partial<Settings>);
    const { blob } = await exportBackup(PASS);
    // A phone whose storage came back empty.
    closeDb();
    globalThis.indexedDB = new IDBFactory();
    __resetForTests();
    await open();
    await fill(blob, 'not the passphrase');
    expect(await screen.findByText(backupMessage('wrong-passphrase-or-damaged'))).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    const s = await getSettings();
    expect(s.region).toBeNull();
    expect(s.setupComplete).toBe(false);
});

it('has a message for every backup error code', () => {
    const codes: BackupError['code'][] = [
        'not-a-backup',
        'unsupported-version',
        'wrong-passphrase-or-damaged',
        'invalid-contents',
        'key-change-needs-confirmation',
        'passphrase-too-short',
    ];
    for (const code of codes) expect(backupMessage(code).length).toBeGreaterThan(0);
});
