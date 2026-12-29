import { useState } from 'react';
import type { Settings } from '../../store';
import type { SetupStep } from '../router';
import { dismissInstall, installOffer } from '../setup/finish';
import { Genres } from '../setup/Genres';
import { Install } from '../setup/Install';
import { Loved } from '../setup/Loved';
import { Region } from '../setup/Region';
import { Safety } from '../setup/Safety';
import { Stars } from '../setup/Stars';
import { Tropes } from '../setup/Tropes';

export function Setup({ step, settings }: { step: SetupStep; settings: Settings }) {
    if (step === 1) return <First setupComplete={settings.setupComplete} />;
    if (step === 2) return <Genres />;
    if (step === 3) return <Tropes />;
    if (step === 4) return <Loved setupComplete={settings.setupComplete} />;
    if (step === 5) return <Safety />;
    return <Stars />;
}

/**
 * Step 1 opens with the install screen when there is one to show, then Region.
 * Decided once, when the step mounts, so the screen doesn't vanish mid-read.
 */
function First({ setupComplete }: { setupComplete: boolean }) {
    const [offer, setOffer] = useState(() => installOffer(setupComplete));
    if (offer === null) return <Region />;
    return (
        <Install
            offer={offer}
            onDone={() => {
                dismissInstall();
                setOffer(null);
            }}
        />
    );
}
