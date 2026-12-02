import { Region } from '../setup/Region';
import { Tropes } from '../setup/Tropes';

// Steps 3 and 4 are stubs until Tasks 6 to 8 replace them.
const HEADINGS = {
    3: 'Set your safety filters',
    4: 'Only starred shows?',
} as const;

export function Setup({ step }: { step: 1 | 2 | 3 | 4 }) {
    if (step === 1) return <Region />;
    if (step === 2) return <Tropes />;
    return <h1>{HEADINGS[step]}</h1>;
}
