export interface SwitchProps {
    label: string;
    description?: string;
    checked: boolean;
    disabled?: boolean;
    onChange(next: boolean): void;
}

export function Switch({ label, description, checked, disabled, onChange }: SwitchProps) {
    return (
        <button
            type="button"
            role="switch"
            className="lw-app-switch"
            aria-checked={checked}
            aria-disabled={disabled ? 'true' : undefined}
            onClick={() => {
                if (!disabled) onChange(!checked);
            }}
        >
            <span className="lw-app-switch__text">
                <span className="lw-app-switch__label">{label}</span>
                {description ? <span className="lw-app-switch__desc">{description}</span> : null}
            </span>
            <span className="lw-app-switch__track" aria-hidden="true">
                <span className="lw-app-switch__thumb" />
            </span>
        </button>
    );
}
