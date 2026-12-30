// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import {
    exportBackup,
    getIdentity,
    getOrCreateIdentity,
    getSettings,
    getUsageCounts,
    noteFeature,
    saveSettings,
    setHidden,
    setLiked,
    setUsageCounts,
    type Settings as S,
} from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { __usageRecordForTests } from '../../store/usage';
import { OfflineError } from '../data';
import { ReportContext } from '../errors';
import { reload } from '../reload';
import { PRIVACY_URL, Settings } from './Settings';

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
const avail = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('../data', async (orig) => ({
    ...(await orig<typeof import('../data')>()),
    loadAvailability: vi.fn(async () => {
        if (avail.value instanceof Error) throw avail.value;
        return { data: avail.value, fromCache: false };
    }),
}));

const PASS = 'correct horse battery';
const done = { region: 'US', services: ['netflix', 'max'], setupComplete: true } as Partial<S>;

beforeEach(async () => {
    closeDb();
    __resetForTests();
    avail.value = structuredClone(availabilityFixture);
    vi.mocked(reload).mockClear();
    history.replaceState(null, '', '/settings');
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const show = async (report = vi.fn()) => {
    await saveSettings(done);
    render(
        <ReportContext.Provider value={report}>
            <Settings settings={await getSettings()} />
        </ReportContext.Provider>,
    );
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    return report;
};
const regionRow = () => screen.getByRole('link', { name: /Region and services/ });

it('sums up the region and services, and opens Region from Settings', async () => {
    await show();
    await vi.waitFor(() => expect(regionRow().textContent).toContain('United States · Netflix, Max'));
    await userEvent.click(regionRow());
    expect(location.pathname).toBe('/setup/1');
    expect((history.state as { from?: string } | null)?.from).toBe('settings');
});

it('offline, the region row has no summary and nothing is reported', async () => {
    avail.value = new OfflineError();
    const report = await show();
    await new Promise((r) => setTimeout(r, 20));
    expect(regionRow().textContent).not.toContain('United States');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(report).not.toHaveBeenCalled();
});

const hiddenRow = () => screen.getByRole('link', { name: /^Not for me/ });

it('counts the shows marked Not for me, after Region and services, and opens the list', async () => {
    await setHidden(90001, true);
    await setHidden(90002, true);
    await show();
    await vi.waitFor(() => expect(hiddenRow().textContent).toBe('Not for me (2)'));
    expect(hiddenRow().getAttribute('href')).toBe('/settings/not-for-me');
    expect(regionRow().compareDocumentPosition(hiddenRow()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(hiddenRow());
    expect(location.pathname).toBe('/settings/not-for-me');
});

const lovedRow = () => screen.getByRole('link', { name: /Shows you've loved/ });

it("has Shows you've loved after Region, with None yet, and opens step 4 from Settings", async () => {
    await show();
    await vi.waitFor(() => expect(within(lovedRow()).getByText('None yet')).toBeTruthy());
    expect(lovedRow().getAttribute('href')).toBe('/setup/4');
    expect(regionRow().compareDocumentPosition(lovedRow()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(lovedRow().compareDocumentPosition(hiddenRow()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(lovedRow());
    expect(location.pathname).toBe('/setup/4');
    expect((history.state as { from?: string }).from).toBe('settings');
});

it("counts liked shows on the Shows you've loved row", async () => {
    await setLiked(90001, true);
    await setLiked(90002, true);
    await show();
    await vi.waitFor(() => expect(within(lovedRow()).getByText('2 liked')).toBeTruthy());
});

it('says None yet when nothing is marked Not for me', async () => {
    await show();
    await vi.waitFor(() => expect(hiddenRow().textContent).toContain('Not for me (0)'));
    expect(within(hiddenRow()).getByText('None yet')).toBeTruthy();
});

it('has the Backup card with its note, and a danger Delete my data', async () => {
    await show();
    const backup = screen.getByRole('region', { name: 'Backup' });
    expect(within(backup).getByRole('button', { name: 'Export' })).toBeTruthy();
    expect(within(backup).getByRole('button', { name: 'Import' })).toBeTruthy();
    expect(
        within(backup).getByText(
            "Your backup is encrypted with a passphrase you choose. We can't recover it if you forget it.",
        ),
    ).toBeTruthy();
    const data = screen.getByRole('region', { name: 'Your data' });
    expect(within(data).getByRole('button', { name: 'Delete my data' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
});

it('Export downloads the backup and says so', async () => {
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => {
        created.push(b);
        return 'blob:lwtv';
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push(this);
    });
    await show();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    const sheet = screen.getByRole('dialog', { name: 'Export a backup' });
    expect(document.activeElement).toBe(within(sheet).getByLabelText('Passphrase'));
    await userEvent.type(within(sheet).getByLabelText('Passphrase'), PASS);
    await userEvent.type(within(sheet).getByLabelText('Confirm passphrase'), PASS);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Export' }));

    expect(await screen.findByText('Backup saved.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(created).toHaveLength(1);
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toMatch(/^lwtv-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(clicked[0].getAttribute('href')).toBe('blob:lwtv');
    // Safari can save an empty file when the URL goes away in the same tick as the click.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:lwtv'), { timeout: 3000 });
});

it('Export refuses mismatched or short passphrases, and Escape closes it', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:lwtv') as typeof URL.createObjectURL;
    await show();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    const sheet = screen.getByRole('dialog', { name: 'Export a backup' });
    await userEvent.type(within(sheet).getByLabelText('Passphrase'), PASS);
    await userEvent.type(within(sheet).getByLabelText('Confirm passphrase'), PASS + 'x');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Export' }));
    expect(await within(sheet).findByText("The passphrases don't match.")).toBeTruthy();

    await userEvent.clear(within(sheet).getByLabelText('Passphrase'));
    await userEvent.clear(within(sheet).getByLabelText('Confirm passphrase'));
    await userEvent.type(within(sheet).getByLabelText('Passphrase'), 'seven77');
    await userEvent.type(within(sheet).getByLabelText('Confirm passphrase'), 'seven77');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Export' }));
    expect(await within(sheet).findByText('That passphrase is too short.')).toBeTruthy();
    expect(URL.createObjectURL).not.toHaveBeenCalled();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
});

/** A backup made on another phone, with its own rating key, and that key's public half. */
async function backupFromAnotherPhone(): Promise<{ blob: Blob; key: string }> {
    await saveSettings({ ...done, region: 'GB' });
    const key = (await getOrCreateIdentity()).publicKeyRaw;
    const { blob } = await exportBackup(PASS);
    closeDb();
    globalThis.indexedDB = new IDBFactory();
    __resetForTests();
    return { blob, key };
}

const importFile = async (blob: Blob) => {
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    const sheet = screen.getByRole('dialog', { name: 'Restore from a backup' });
    expect(within(sheet).getByText('Restoring replaces everything on this device.')).toBeTruthy();
    await userEvent.upload(within(sheet).getByLabelText('Backup file'), new File([blob], 'b.json'));
    await userEvent.type(within(sheet).getByLabelText('Passphrase'), PASS);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Restore' }));
    return sheet;
};

it('Import of a backup with another key asks first, then replaces the key and reloads to Shows', async () => {
    const other = await backupFromAnotherPhone();
    await getOrCreateIdentity(); // this phone's own key
    await show();
    const sheet = await importFile(other.blob);

    expect(
        await within(sheet).findByText(
            "This backup has a different rating key from this device. Replace this device's key with the one in the backup?",
        ),
    ).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    // The Restore button it replaced had focus; focus moves to the new choice, not the page.
    expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: 'Replace key' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Replace key' }));

    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(location.pathname).toBe('/');
    expect((await getIdentity())?.publicKeyRaw).toBe(other.key);
    expect((await getSettings()).region).toBe('GB');
});

it('Import: Cancel at the key question keeps this device as it was', async () => {
    const other = await backupFromAnotherPhone();
    const mine = (await getOrCreateIdentity()).publicKeyRaw;
    await show();
    const sheet = await importFile(other.blob);
    await within(sheet).findByRole('button', { name: 'Replace key' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
    expect((await getIdentity())?.publicKeyRaw).toBe(mine);
    expect((await getSettings()).region).toBe('US');
});

it('Import of a backup with this phone\'s own key restores without asking', async () => {
    await saveSettings({ ...done, region: 'GB' });
    await getOrCreateIdentity();
    const { blob } = await exportBackup(PASS);
    await show(); // saves US over GB
    await importFile(blob);

    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Replace key' })).toBeNull();
    expect((await getSettings()).region).toBe('GB');
});

it('Delete my data opens the confirmation, and Cancel puts focus back in Settings', async () => {
    await show();
    await userEvent.click(screen.getByRole('button', { name: 'Delete my data' }));
    expect(screen.getByRole('alertdialog', { name: 'Delete everything?' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete my data' }));
    expect((await getSettings()).setupComplete).toBe(true);
});

describe('Send anonymous usage counts', () => {
    const usageSwitch = () => screen.getByRole('switch', { name: /Send anonymous usage counts/ });
    let posts: Array<{ route: string; body: unknown }>;

    beforeEach(() => {
        posts = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (route: string, init: RequestInit) => {
                posts.push({ route, body: JSON.parse(String(init.body)) });
                return new Response(null, { status: 204 });
            }),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('is off by default, says what it sends, and links the privacy notes', async () => {
        await show();
        const card = screen.getByRole('region', { name: 'Usage counts' });
        await vi.waitFor(() => expect(usageSwitch().getAttribute('aria-disabled')).toBeNull());
        expect(usageSwitch().getAttribute('aria-checked')).toBe('false');
        expect(card.textContent).toContain('never what you chose');
        const link = within(card).getByRole('link', { name: /What's sent/ });
        expect(link.getAttribute('href')).toBe(PRIVACY_URL);
        expect(link.getAttribute('target')).toBe('_blank');
        expect(posts).toEqual([]);
    });

    it('turning it on saves the choice and sends this week\'s ping', async () => {
        await show();
        await vi.waitFor(() => expect(usageSwitch().getAttribute('aria-disabled')).toBeNull());
        await userEvent.click(usageSwitch());

        expect(usageSwitch().getAttribute('aria-checked')).toBe('true');
        await vi.waitFor(() => expect(posts.map((p) => p.route)).toEqual(['/api/usage']));
        expect(await getUsageCounts()).toBe(true);
    });

    it('turning it off clears what was waiting to be sent', async () => {
        await setUsageCounts(true);
        await noteFeature('rated');
        await show();
        await vi.waitFor(() => expect(usageSwitch().getAttribute('aria-checked')).toBe('true'));

        await userEvent.click(usageSwitch());

        await vi.waitFor(async () => expect(await getUsageCounts()).toBe(false));
        const state = await __usageRecordForTests();
        expect(state?.used).toEqual({});
        expect(state?.errors).toBeNull();
    });
});

it('with usage counts on, an export is noted as the backup flag', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:lwtv') as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    try {
        await setUsageCounts(true);
        await show();
        await userEvent.click(screen.getByRole('button', { name: 'Export' }));
        const sheet = screen.getByRole('dialog', { name: 'Export a backup' });
        await userEvent.type(within(sheet).getByLabelText('Passphrase'), PASS);
        await userEvent.type(within(sheet).getByLabelText('Confirm passphrase'), PASS);
        await userEvent.click(within(sheet).getByRole('button', { name: 'Export' }));
        expect(await screen.findByText('Backup saved.')).toBeTruthy();

        await vi.waitFor(async () => {
            const state = await __usageRecordForTests();
            expect(Object.values(state?.used ?? {}).flat()).toEqual(['backup']);
        });
    } finally {
        vi.unstubAllGlobals();
    }
});
