// Stubs until Tasks 5 to 8 replace them with the real screens.
const HEADINGS = {
    1: 'Where are you watching?',
    2: 'Choose your tropes',
    3: 'Set your safety filters',
    4: 'Only starred shows?',
} as const;

export function Setup({ step }: { step: 1 | 2 | 3 | 4 }) {
    return <h1>{HEADINGS[step]}</h1>;
}
