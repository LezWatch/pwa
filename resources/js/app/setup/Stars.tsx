import { useEffect, useState } from 'react';
import { getSettings, saveSettings, type Settings } from '../../store';
import { loadCatalogue, OfflineError } from '../data';
import { Alert } from '../design';
import { useReport } from '../errors';
import { navigate } from '../router';
import { ChoiceCard } from '../ui/ChoiceCard';
import { Switch } from '../ui/Switch';
import { dismissInstall, finishSetup, STAR_DESCRIPTIONS } from './finish';
import { InstallSheet } from './InstallSheet';
import { hasAntiShows } from './logic';
import { SetupLayout } from './SetupLayout';

type Tier = Settings['starTiers'][number];

const TIERS: Array<{ id: Tier; label: string }> = [
    { id: 'gold', label: 'Gold' },
    { id: 'silver', label: 'Silver' },
    { id: 'bronze', label: 'Bronze' },
];

const NONE_YET = " None right now. Once any exist, they're hidden until you turn this on.";

function Star({ tier }: { tier: Tier | 'anti' }) {
    return (
        <span className={`lw-app-star lw-app-star--${tier}`} aria-hidden="true">
            ★
        </span>
    );
}

export function Stars() {
    const report = useReport();
    const [hasAnti, setHasAnti] = useState<boolean | null>(null);
    const [offline, setOffline] = useState(false);
    const [only, setOnly] = useState(false);
    const [tiers, setTiers] = useState<Tier[]>(['gold', 'silver', 'bronze']);
    const [anti, setAnti] = useState(false);
    const [sheet, setSheet] = useState(false);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let live = true;
        (async () => {
            const settings = await getSettings();
            const { data } = await loadCatalogue();
            if (!live) return;
            setHasAnti(hasAntiShows(data));
            setOnly(settings.starsOnly);
            setTiers(settings.starTiers);
            setAnti(settings.showAnti);
        })().catch((e) => {
            if (!live) return;
            if (e instanceof OfflineError) setOffline(true);
            else report(e);
        });
        return () => {
            live = false;
        };
    }, [report]);

    const layout = { step: 4 as const, title: 'Only starred shows?' };
    if (offline) {
        return (
            <SetupLayout {...layout} onContinue={() => {}} continueDisabled>
                <Alert tone="warning" label="Offline">
                    You're offline, and the show list hasn't downloaded yet. Connect once to finish setup.
                </Alert>
            </SetupLayout>
        );
    }
    if (hasAnti === null) return null;

    const home = () => navigate({ name: 'home' });
    const noTier = only && tiers.length === 0;

    const finish = () => {
        setBusy(true);
        (async () => {
            await saveSettings({
                starsOnly: only,
                starTiers: tiers,
                showAnti: hasAnti ? anti : false,
                setupComplete: true,
            });
            const { showIosInstall } = await finishSetup();
            // The sheet shows here, before Home, so "Not now" is the last step of setup.
            if (showIosInstall) setSheet(true);
            else home();
        })().catch((e) => {
            setBusy(false);
            report(e);
        });
    };

    const toggleTier = (id: Tier, on: boolean) =>
        setTiers((t) => TIERS.map((x) => x.id).filter((x) => (x === id ? on : t.includes(x))));

    return (
        <>
            <SetupLayout
                {...layout}
                intro="Stars mark standout shows. Leave this off to see everything, starred or not."
                footer={noTier ? 'Pick at least one star, or turn this off.' : undefined}
                onContinue={finish}
                continueLabel="Show My List"
                continueDisabled={noTier || busy}
            >
                <Switch
                    label="Only show starred shows"
                    description="Hides every show without a star. Pick which stars below."
                    checked={only}
                    onChange={setOnly}
                />
                {TIERS.map((t) => (
                    <ChoiceCard
                        key={t.id}
                        type="checkbox"
                        name={`tier-${t.id}`}
                        label={t.label}
                        description={STAR_DESCRIPTIONS[t.id]}
                        icon={<Star tier={t.id} />}
                        checked={tiers.includes(t.id)}
                        disabled={!only}
                        onChange={(on) => toggleTier(t.id, on)}
                    />
                ))}
                <div className="lw-app-anti">
                    <Star tier="anti" />
                    <Switch
                        label="Show Black-star shows"
                        description={STAR_DESCRIPTIONS.anti + (hasAnti ? '' : NONE_YET)}
                        checked={anti}
                        disabled={!hasAnti}
                        onChange={setAnti}
                    />
                </div>
            </SetupLayout>
            {sheet ? (
                <InstallSheet
                    onDismiss={() => {
                        dismissInstall();
                        home();
                    }}
                />
            ) : null}
        </>
    );
}
