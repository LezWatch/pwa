import { SlidersIcon } from './icons';
import type { Chip } from './labels';

export function ChipRow({ chips, onOpen }: { chips: Chip[]; onOpen(from: HTMLElement): void }) {
    return (
        <div role="group" aria-label="Active filters" className="lw-app-chips">
            <button type="button" className="lw-app-chip lw-app-chip--filters" onClick={(e) => onOpen(e.currentTarget)}>
                <SlidersIcon />
                Filters
            </button>
            {chips.map((chip) => (
                <button
                    key={chip.key}
                    type="button"
                    className="lw-app-chip"
                    aria-label={chip.name}
                    onClick={(e) => onOpen(e.currentTarget)}
                >
                    {chip.icon && <span aria-hidden="true">{chip.icon}</span>}
                    {chip.text}
                </button>
            ))}
        </div>
    );
}
