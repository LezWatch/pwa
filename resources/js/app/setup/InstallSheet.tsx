import { Button } from '../design';

export function InstallSheet({ onDismiss }: { onDismiss(): void }) {
    return (
        <div className="lw-app-sheet" role="dialog" aria-modal="true" aria-labelledby="install-title">
            <div className="lw-app-sheet__panel">
                <h2 id="install-title" className="lw-app-setup__h2">
                    Keep your choices
                </h2>
                <p>
                    Add LezWatch.TV to your Home Screen so your choices are kept: tap Share, then Add to Home Screen.
                </p>
                <Button onClick={onDismiss}>Not now</Button>
            </div>
        </div>
    );
}
