import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackupError, importBackup } from '../../store';
import { Alert, Button, Field } from '../design';
import { useReport } from '../errors';
import { reload } from '../reload';

const MESSAGES: Record<BackupError['code'], string> = {
    'not-a-backup': "That file isn't a LezWatch.TV backup.",
    'unsupported-version': 'That backup was made by a newer version of the app. Update the app and try again.',
    'wrong-passphrase-or-damaged': "The passphrase is wrong, or the backup file is damaged. Check the passphrase and try again.",
    'invalid-contents': "That backup can't be read. It may be damaged.",
    'key-change-needs-confirmation':
        'This backup would replace the rating key on this device. Restoring it here would change that key, so it was not restored.',
    'passphrase-too-short': 'That passphrase is too short.',
};

/** The plain-language message for a backup error code. */
export function backupMessage(code: BackupError['code']): string {
    return MESSAGES[code];
}

const KEY_QUESTION =
    "This backup has a different rating key from this device. Replace this device's key with the one in the backup?";

/**
 * Restores a backup over everything on this device. In setup there is no key to
 * replace. After setup (`afterSetup`), a backup with a different key asks first.
 */
export function RestoreSheet({ onClose, afterSetup = false }: { onClose(): void; afterSetup?: boolean }) {
    const report = useReport();
    const fileRef = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File | null>(null);
    const [passphrase, setPassphrase] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [askKey, setAskKey] = useState(false);
    const replaceKey = useRef<HTMLDivElement>(null);

    useEffect(() => {
        fileRef.current?.focus();
    }, []);

    // The Restore button that had focus is replaced by the question; focus its answer.
    // A layout effect, so focus moves in the same commit that shows the question: React 19
    // can run a passive effect after the new button is already on screen.
    useLayoutEffect(() => {
        if (askKey) replaceKey.current?.querySelector('button')?.focus();
    }, [askKey]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !busy) onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose, busy]);

    const restore = async (allowKeyChange = false) => {
        if (!file || busy) return;
        setBusy(true);
        setError(null);
        try {
            // In setup, never allowKeyChange: a device in setup has no key to replace.
            await importBackup(file, passphrase, { allowKeyChange });
            history.replaceState(null, '', '/');
            reload();
        } catch (e) {
            setBusy(false);
            if (afterSetup && e instanceof BackupError && e.code === 'key-change-needs-confirmation') setAskKey(true);
            else if (e instanceof BackupError) setError(backupMessage(e.code));
            else report(e);
        }
    };

    return (
        <div className="lw-app-sheet" role="dialog" aria-modal="true" aria-labelledby="restore-title">
            <div className="lw-app-sheet__panel">
                <h2 id="restore-title" className="lw-app-setup__h2">
                    Restore from a backup
                </h2>
                {afterSetup ? <p className="lw-app-small">Restoring replaces everything on this device.</p> : null}
                <div className="lw-field">
                    <label className="lw-field__label" htmlFor="restore-file">
                        Backup file
                    </label>
                    <input
                        ref={fileRef}
                        id="restore-file"
                        type="file"
                        className="lw-input"
                        onChange={(e) => {
                            setFile(e.target.files?.[0] ?? null);
                            setAskKey(false);
                        }}
                    />
                </div>
                <Field
                    id="restore-passphrase"
                    label="Passphrase"
                    // The design system passes kind straight to the input's type; its typings omit password.
                    kind={'password' as 'text'}
                    value={passphrase}
                    onChange={(e) => {
                        setPassphrase(e.target.value as string);
                        setAskKey(false);
                    }}
                />
                {error ? (
                    <Alert tone="danger" label="Couldn't restore">
                        {error}
                    </Alert>
                ) : null}
                {askKey ? (
                    <>
                        <Alert tone="warning" label="Rating key">
                            {KEY_QUESTION}
                        </Alert>
                        <div ref={replaceKey}>
                            <Button onClick={() => void restore(true)} disabled={busy}>
                                Replace key
                            </Button>
                        </div>
                    </>
                ) : (
                    <Button onClick={() => void restore()} disabled={!file || passphrase === '' || busy}>
                        Restore
                    </Button>
                )}
                <button type="button" className="lw-app-linkbtn" onClick={onClose} disabled={busy}>
                    Cancel
                </button>
            </div>
        </div>
    );
}
