import { useEffect, useState } from 'react';
import { getSettings, saveSettings, type Settings } from '../../store';
import { Alert } from '../design';
import { useReport } from '../errors';
import { navigate } from '../router';
import { ChoiceCard } from '../ui/ChoiceCard';
import { Switch } from '../ui/Switch';
import { SetupLayout } from './SetupLayout';

type Triggers = Settings['triggers'];

const OPTIONS: Array<{ value: Triggers; label: string }> = [
    { value: 'show-all', label: 'Show all shows' },
    { value: 'hide-high', label: 'Hide shows with High warnings' },
    { value: 'hide-med-high', label: 'Hide shows with Medium or High warnings' },
    { value: 'hide-any', label: 'Hide shows with any warning' },
];

export function Safety() {
    const report = useReport();
    const [ready, setReady] = useState(false);
    const [death, setDeath] = useState(true);
    const [triggers, setTriggers] = useState<Triggers>('show-all');

    useEffect(() => {
        let live = true;
        getSettings().then(
            (s) => {
                if (!live) return;
                setDeath(s.hideQueerDeath);
                setTriggers(s.triggers);
                setReady(true);
            },
            (e) => live && report(e),
        );
        return () => {
            live = false;
        };
    }, [report]);

    if (!ready) return null;

    const save = () => {
        saveSettings({ hideQueerDeath: death, triggers })
            .then(() => navigate({ name: 'setup', step: 4 }))
            .catch(report);
    };

    return (
        <SetupLayout step={3} title="Set your safety filters" intro="Change these any time in Settings." onContinue={save}>
            <Switch
                label="Hide shows where a queer character dies"
                description="On by default. Those shows are left off your list, so nothing gets spoiled."
                checked={death}
                onChange={setDeath}
            />
            <fieldset className="lw-app-fieldset">
                <legend className="lw-app-setup__h2">Trigger warnings</legend>
                <p className="lw-app-small">
                    Some shows carry a Low, Medium or High warning for how triggering they might be. What should we
                    hide?
                </p>
                {OPTIONS.map((o) => (
                    <ChoiceCard
                        key={o.value}
                        type="radio"
                        name="triggers"
                        label={o.label}
                        checked={triggers === o.value}
                        onChange={() => setTriggers(o.value)}
                    />
                ))}
            </fieldset>
            <Alert tone="info" label="Unrated shows always appear">
                Not every show has a warning. Those are marked "No warning listed", which doesn't mean no triggers.
            </Alert>
        </SetupLayout>
    );
}
