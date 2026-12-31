import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button } from './design';
import { NEW_ORIGIN } from './move';
import { ExportSheet } from './settings/ExportSheet';

const NEW_HOST = new URL(NEW_ORIGIN).host;

/**
 * Shown above every screen on the old address, once setup is done. The person's data
 * lives on this address only, so the way across is a backup: save one here, restore it
 * on the new address. Not dismissible: the old address will stop serving the app.
 */
export function MoveNotice() {
    const [open, setOpen] = useState<null | 'steps' | 'export'>(null);
    const [saved, setSaved] = useState(false);
    const opener = useRef<HTMLDivElement>(null);
    const wasOpen = useRef(false);

    // Back on the notice's button when the sheet closes, so focus isn't lost to the page top.
    useLayoutEffect(() => {
        if (open === null && wasOpen.current) opener.current?.querySelector('button')?.focus();
        wasOpen.current = open !== null;
    }, [open]);

    return (
        <aside className="lw-app-move" aria-label="LezWatch.TV has moved">
            <Alert tone="warning" label="We've moved">
                LezWatch.TV now lives at {NEW_HOST}. Your shows and settings stay here unless you move them.
            </Alert>
            <div ref={opener}>
                <Button variant="outline" onClick={() => setOpen('steps')}>
                    How to move
                </Button>
            </div>
            {open === 'steps' ? <MoveSheet saved={saved} onBackup={() => setOpen('export')} onClose={() => setOpen(null)} /> : null}
            {open === 'export' ? (
                <ExportSheet
                    onClose={() => setOpen('steps')}
                    onSaved={() => {
                        setSaved(true);
                        setOpen('steps');
                    }}
                />
            ) : null}
        </aside>
    );
}

function MoveSheet({ saved, onBackup, onClose }: { saved: boolean; onBackup(): void; onClose(): void }) {
    const panel = useRef<HTMLDivElement>(null);

    useEffect(() => {
        panel.current?.querySelector<HTMLElement>('a, button')?.focus();
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div className="lw-app-sheet" role="dialog" aria-modal="true" aria-labelledby="move-title">
            <div className="lw-app-sheet__panel lw-app-move__sheet" ref={panel}>
                <h2 id="move-title" className="lw-app-setup__h2">
                    Move to {NEW_HOST}
                </h2>
                <p className="lw-app-small">
                    Your browser keeps what you saved for each address apart, so it can't come along by itself. A
                    backup carries it across.
                </p>
                <ol className="lw-app-move__steps">
                    <li>
                        <strong>Save a backup here.</strong> Pick a passphrase you'll remember for a few minutes.
                        {saved ? (
                            <Alert tone="success" label="Backup saved">
                                Your backup file is saved. Go on to step 2.
                            </Alert>
                        ) : (
                            <div>
                                <Button onClick={onBackup}>Save a backup</Button>
                            </div>
                        )}
                    </li>
                    <li>
                        <strong>Open {NEW_HOST} in your browser.</strong> If you use LezWatch.TV from your Home
                        Screen, add the new address there too, and open it from there.
                    </li>
                    <li>
                        <strong>Restore your backup.</strong> On the first setup screen, tap "Have a backup? Restore
                        it", choose the file and type the passphrase. Then you can remove the old app.
                    </li>
                </ol>
                <Button variant={saved ? 'solid' : 'outline'} href={NEW_ORIGIN + '/'}>
                    Open {NEW_HOST}
                </Button>
                <button type="button" className="lw-app-linkbtn" onClick={onClose}>
                    Not now
                </button>
            </div>
        </div>
    );
}
