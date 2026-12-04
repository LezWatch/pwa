import { SlidersIcon, XIcon } from './icons';
import type { Chip } from './labels';
import type { Settings } from '../../store';

export function ChipRow({
    chips,
    onOpen,
    onRemove,
}: {
    chips: Chip[];
    onOpen(from: HTMLElement): void;
    /** Takes one filter off, with the settings change that does it. */
    onRemove(patch: Partial<Settings>): void;
}) {
    return (
        <div role="group" aria-label="Active filters" className="lw-app-chips">
            <button type="button" className="lw-app-chip lw-app-chip--filters" onClick={(e) => onOpen(e.currentTarget)}>
                <SlidersIcon />
                Filters
            </button>
            {chips.map((chip) => (
                <span key={chip.key} className="lw-app-chipset">
                    <button
                        type="button"
                        className="lw-app-chip lw-app-chip--label"
                        aria-label={chip.name}
                        onClick={(e) => onOpen(e.currentTarget)}
                    >
                        {chip.icon && <span aria-hidden="true">{chip.icon}</span>}
                        {chip.text}
                    </button>
                    <button
                        type="button"
                        className="lw-app-chip lw-app-chip--remove"
                        aria-label={chip.removeName}
                        onClick={() => onRemove(chip.remove)}
                    >
                        <XIcon />
                    </button>
                </span>
            ))}
        </div>
    );
}
