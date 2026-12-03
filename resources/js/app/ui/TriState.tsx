export type TriValue = 'exclude' | 'any' | 'include';

export interface TriStateProps {
    name: string;
    label: string;
    value: TriValue;
    onChange(value: TriValue): void;
}

const OPTIONS: { value: TriValue; word: string; icon: string }[] = [
    { value: 'exclude', word: 'Exclude', icon: '✕' },
    { value: 'any', word: 'Any', icon: '−' },
    { value: 'include', word: 'Include', icon: '✓' },
];

export function TriState({ name, label, value, onChange }: TriStateProps) {
    return (
        <div className="lw-app-tri" role="radiogroup" aria-label={label}>
            {OPTIONS.map((option) => (
                <label key={option.value} className={`lw-app-tri__option lw-app-tri__option--${option.value}`}>
                    <input
                        type="radio"
                        name={name}
                        value={option.value}
                        checked={value === option.value}
                        aria-label={`${option.word} ${label}`}
                        onChange={() => onChange(option.value)}
                    />
                    <span aria-hidden="true">{option.icon}</span>
                </label>
            ))}
        </div>
    );
}
