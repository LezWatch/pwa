export interface ToggleTileProps {
    mark: string;
    label: string;
    pressed: boolean;
    onToggle(): void;
}

export function ToggleTile({ mark, label, pressed, onToggle }: ToggleTileProps) {
    return (
        <button type="button" className="lw-app-tile" aria-pressed={pressed} onClick={onToggle}>
            <span className="lw-app-tile__mark" aria-hidden="true">
                {mark}
            </span>
            <span className="lw-app-tile__label">{label}</span>
            <span className="lw-app-tile__tick" aria-hidden="true">
                {pressed ? '✓' : ''}
            </span>
        </button>
    );
}
