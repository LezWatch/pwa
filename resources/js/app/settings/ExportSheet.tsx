import { useEffect, useRef, useState } from 'react';
import { BackupError, exportBackup, noteFeature } from '../../store';
import { Alert, Button, Field } from '../design';
import { useReport } from '../errors';
import { backupMessage } from '../setup/RestoreSheet';
import { saveFile } from './download';

export function ExportSheet({ onClose, onSaved }: { onClose(): void; onSaved(): void }) {
    const report = useReport();
    const panel = useRef<HTMLDivElement>(null);
    const [passphrase, setPassphrase] = useState('');
    const [confirm, setConfirm] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        panel.current?.querySelector<HTMLInputElement>('input')?.focus();
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !busy) onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose, busy]);

    const save = async () => {
        if (busy) return;
        if (passphrase !== confirm) {
            setError("The passphrases don't match.");
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const { blob, filename } = await exportBackup(passphrase);
            saveFile(blob, filename);
            void noteFeature('backup');
            onSaved();
        } catch (e) {
            setBusy(false);
            if (e instanceof BackupError) setError(backupMessage(e.code));
            else report(e);
        }
    };

    return (
        <div className="lw-app-sheet" role="dialog" aria-modal="true" aria-labelledby="export-title">
            <div className="lw-app-sheet__panel" ref={panel}>
                <h2 id="export-title" className="lw-app-setup__h2">
                    Export a backup
                </h2>
                <p className="lw-app-small">
                    Choose a passphrase of at least 8 characters. You'll need it to restore this backup, and we can't
                    recover it for you.
                </p>
                <p className="lw-app-small">
                    If you've rated a show, this file also holds your rating key. Anyone with the file and the
                    passphrase could rate as you or delete your ratings, so keep it somewhere private.
                </p>
                <Field
                    id="export-passphrase"
                    label="Passphrase"
                    // The design system passes kind straight to the input's type; its typings omit password.
                    kind={'password' as 'text'}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value as string)}
                />
                <Field
                    id="export-confirm"
                    label="Confirm passphrase"
                    kind={'password' as 'text'}
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value as string)}
                />
                {error ? (
                    <Alert tone="danger" label="Couldn't export">
                        {error}
                    </Alert>
                ) : null}
                <Button onClick={save} disabled={passphrase === '' || confirm === '' || busy}>
                    Export
                </Button>
                <button type="button" className="lw-app-linkbtn" onClick={onClose} disabled={busy}>
                    Cancel
                </button>
            </div>
        </div>
    );
}
