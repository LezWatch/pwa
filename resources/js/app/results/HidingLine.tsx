import { useId, useState } from 'react';
import type { Settings } from '../../store';
import { navigate } from '../router';
import { Switch } from '../ui/Switch';
import { ChevronIcon } from './icons';
import { HIDE_SWITCHES, hidingText, NOT_FOR_ME_LINK } from './labels';

type HidePatch = Partial<Pick<Settings, (typeof HIDE_SWITCHES)[number]['key']>>;

/**
 * "Hiding: Nothing", or what the three hide switches and Not for me leave out. Tapping the line
 * opens the switches under it, and each one saves at once. `hidden` counts the Not for me shows
 * left out, and with any there the panel links to them. It is null while the marks are being
 * read: the line then never says "Nothing", which it might have to take back.
 */
export function HidingLine({ settings, hidden, onChange }: { settings: Settings; hidden: number | null; onChange(patch: HidePatch): void }) {
    const [open, setOpen] = useState(false);
    const panel = useId();
    const text = hidingText(settings, hidden ?? 0);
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
                    <strong>Hiding:</strong> {hidden === null && text === 'Nothing' ? null : text}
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
                    {hidden !== null && hidden > 0 ? (
                        <a
                            href="/settings/not-for-me"
                            className="lw-app-hiding__link"
                            onClick={(e) => {
                                e.preventDefault();
                                navigate({ name: 'not-for-me' });
                            }}
                        >
                            {NOT_FOR_ME_LINK}
                        </a>
                    ) : null}
                </div>
            ) : null}
        </section>
    );
}
