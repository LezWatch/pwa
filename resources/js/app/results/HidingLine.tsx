import { useId, useState } from 'react';
import type { Settings } from '../../store';
import { Switch } from '../ui/Switch';
import { ChevronIcon } from './icons';
import { HIDE_SWITCHES, hidingText } from './labels';

type HidePatch = Partial<Pick<Settings, (typeof HIDE_SWITCHES)[number]['key']>>;

/**
 * "Hiding: Nothing", or what the three hide switches leave out. Tapping the line opens the
 * switches under it, and each one saves at once. Watched and rated are this device's own lists.
 */
export function HidingLine({ settings, onChange }: { settings: Settings; onChange(patch: HidePatch): void }) {
    const [open, setOpen] = useState(false);
    const panel = useId();
    return (
        <section aria-label="Hiding" className="lw-app-hiding" data-open={open}>
            <button
                type="button"
                className="lw-app-hiding__toggle"
                aria-expanded={open}
                aria-controls={panel}
                onClick={() => setOpen((o) => !o)}
            >
                <span className="lw-app-hiding__text">
                    <strong>Hiding:</strong> {hidingText(settings)}
                </span>
                <ChevronIcon />
            </button>
            {open ? (
                <div id={panel} className="lw-app-hiding__panel">
                    {HIDE_SWITCHES.map((h) => (
                        <Switch
                            key={h.key}
                            label={h.label}
                            description={h.description}
                            checked={settings[h.key]}
                            onChange={(v) => onChange({ [h.key]: v })}
                        />
                    ))}
                </div>
            ) : null}
        </section>
    );
}
