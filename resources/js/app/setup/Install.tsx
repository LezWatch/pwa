import { useState } from 'react';
import { Alert, Button } from '../design';
import { useInstallPrompt, type InstallOffer } from './finish';
import { SetupLayout } from './SetupLayout';

export interface InstallProps {
    offer: Exclude<InstallOffer, null>;
    /** Called after Skip, or once the browser's install prompt closes either way. */
    onDone(): void;
}

/**
 * The screen before Region: install first, so nothing chosen in a browser tab
 * is left behind. On iOS the Home Screen app has its own storage, so choices
 * made in Safari don't carry over. Chromium shares storage between the tab and
 * the installed app, so going on here after the prompt loses nothing.
 */
export function Install({ offer, onDone }: InstallProps) {
    const { canInstall, install } = useInstallPrompt();
    const [busy, setBusy] = useState(false);

    const runPrompt = () => {
        setBusy(true);
        // Whatever the prompt does, even if it throws, the person goes on to Region:
        // the app is installed or they said no, and asking again won't help.
        install()
            .catch(() => undefined)
            .finally(onDone);
    };

    return (
        <SetupLayout
            step={1}
            title="Install the app to save your progress"
            intro="Install LezWatch.TV before you pick anything, so your choices are kept on this device."
            onContinue={onDone}
            continueLabel="Skip"
            continueDisabled={busy}
            continueVariant={offer === 'prompt' && canInstall ? 'outline' : 'solid'}
            showProgress={false}
            focusTitle
        >
            {offer === 'ios' ? (
                <>
                    <ol className="lw-app-setup__steps">
                        <li>Tap Share in Safari's toolbar.</li>
                        <li>Choose Add to Home Screen, then Add.</li>
                        <li>Open LezWatch.TV from your Home Screen and set it up there.</li>
                    </ol>
                    <Alert tone="info" label="Why first">
                        Choices you make here in Safari won't carry over to the Home Screen app. It keeps its own
                        copy, so start in the app.
                    </Alert>
                </>
            ) : canInstall ? (
                <div className="lw-app-setup__install">
                    <Button onClick={runPrompt} disabled={busy}>
                        Install LezWatch.TV
                    </Button>
                </div>
            ) : (
                <p>
                    Open your browser's menu and choose Install app or Add to Home screen. If you don't see it,
                    skip this and install later.
                </p>
            )}
        </SetupLayout>
    );
}
