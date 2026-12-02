import { Region } from '../setup/Region';
import { Safety } from '../setup/Safety';
import { Stars } from '../setup/Stars';
import { Tropes } from '../setup/Tropes';

export function Setup({ step }: { step: 1 | 2 | 3 | 4 }) {
    if (step === 1) return <Region />;
    if (step === 2) return <Tropes />;
    if (step === 3) return <Safety />;
    return <Stars />;
}
