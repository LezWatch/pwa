import type { SetupStep } from '../router';
import { Genres } from '../setup/Genres';
import { Region } from '../setup/Region';
import { Safety } from '../setup/Safety';
import { Stars } from '../setup/Stars';
import { Tropes } from '../setup/Tropes';

export function Setup({ step }: { step: SetupStep }) {
    if (step === 1) return <Region />;
    if (step === 2) return <Genres />;
    if (step === 3) return <Tropes />;
    if (step === 4) return <Safety />;
    return <Stars />;
}
