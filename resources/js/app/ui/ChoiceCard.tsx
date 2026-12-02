import type { ReactNode } from 'react';

export interface ChoiceCardProps {
    type: 'radio' | 'checkbox';
    name: string;
    label: string;
    description?: string;
    icon?: ReactNode;
    checked: boolean;
    disabled?: boolean;
    onChange(next: boolean): void;
}

export function ChoiceCard({ type, name, label, description, icon, checked, disabled, onChange }: ChoiceCardProps) {
    return (
        <label className="lw-app-choice" data-checked={checked} data-disabled={disabled ? 'true' : undefined}>
            <input
                type={type}
                name={name}
                checked={checked}
                disabled={disabled}
                aria-disabled={disabled ? 'true' : undefined}
                onChange={(e) => onChange(e.target.checked)}
            />
            {icon ? (
                <span className="lw-app-choice__icon" aria-hidden="true">
                    {icon}
                </span>
            ) : null}
            <span className="lw-app-choice__text">
                <span className="lw-app-choice__label">{label}</span>
                {description ? <span className="lw-app-choice__desc">{description}</span> : null}
            </span>
        </label>
    );
}
