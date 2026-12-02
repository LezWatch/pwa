import { useEffect, useRef, useState } from 'react';
import { BackupError, importBackup } from '../../store';
import type { BackupErrorCode } from '../../store/backup-format';
import { Alert, Button, Field } from '../design';
import { useReport } from '../errors';
import { reload } from '../reload';

const MESSAGES: Record<BackupErrorCode, string> = {
    'not-a-backup': "That file isn't a LezWatch.TV backup.",
    'unsupported-version': 'That backup was made by a newer version of the app. Update the app and try again.',
    'wrong-passphrase-or-damaged': "The passphrase is wrong, or the backup file is damaged. Check the passphrase and try again.",
    'invalid-contents': "That backup can't be read. It may be damaged.",
    'key-change-needs-confirmation':
        'This backup would replace the rating key on this device. Restoring it here would change that key, so it was not restored.',
    'passphrase-too-short': 'That passphrase is too short.',
};

/** The plain-language message for a backup error code. */
export function backupMessage(code: BackupErrorCode): string {
    return MESSAGES[code];
}

export function RestoreSheet({ onClose }: { onClose(): void }) {
    const report = useReport();
    const fileRef = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File | null>(null);
    const [passphrase, setPassphrase] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        fileRef.current?.focus();
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    const restore = async () => {
        if (!file || busy) return;
        setBusy(true);
        setError(null);
        try {
            // Never allowKeyChange: a device in setup has no key to replace.
            await importBackup(file, passphrase);
            history.replaceState(null, '', '/');
            reload();
        } catch (e) {
            setBusy(false);
            if (e instanceof BackupError) setError(backupMessage(e.code));
            else report(e);
        }
    };

    return (
        <div className="lw-app-sheet" role="dialog" aria-modal="true" aria-labelledby="restore-title">
            <div className="lw-app-sheet__panel">
                <h2 id="restore-title" className="lw-app-setup__h2">
                    Restore from a backup
                </h2>
                <div className="lw-field">
                    <label className="lw-field__label" htmlFor="restore-file">
                        Backup file
                    </label>
                    <input
                        ref={fileRef}
                        id="restore-file"
                        type="file"
                        className="lw-input"
                        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    />
                </div>
                <Field
                    id="restore-passphrase"
                    label="Passphrase"
                    // The design system passes kind straight to the input's type; its typings omit password.
                    kind={'password' as 'text'}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value as string)}
                />
                {error ? (
                    <Alert tone="danger" label="Couldn't restore">
                        {error}
                    </Alert>
                ) : null}
                <Button onClick={restore} disabled={!file || passphrase === '' || busy}>
                    Restore
                </Button>
                <button type="button" className="lw-app-linkbtn" onClick={onClose}>
                    Cancel
                </button>
            </div>
        </div>
    );
}
