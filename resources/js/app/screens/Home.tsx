import type { Settings } from '../../store';
import { navigate } from '../router';
import { Alert, Button } from '../design';
import { useInstallPrompt } from '../setup/finish';
import { useUpdateReady } from '../sw-register';

function plural(n: number, one: string, many: string): string {
    return `${n} ${n === 1 ? one : many}`;
}

export function summarise(s: Settings, regionName: string | null = null): string {
    const parts = [
        regionName ?? s.region ?? 'No country chosen',
        s.services === 'all' ? 'all services' : plural(s.services.length, 'service', 'services'),
        plural(Object.keys(s.tropes).length, 'trope', 'tropes'),
        s.hideQueerDeath || s.triggers !== 'show-all' ? 'safety filters on' : 'safety filters off',
    ];
    return parts.join(' · ');
}

export function Home({ settings }: { settings: Settings }) {
    const { canInstall, install } = useInstallPrompt();
    const update = useUpdateReady();
    return (
        <main>
            <h1>Your list</h1>
            {update.ready ? (
                <Alert tone="info">
                    A new version is ready. <Button onClick={update.reload}>Reload</Button>
                </Alert>
            ) : null}
            <p>{summarise(settings)}</p>
            <a
                href="/setup/1"
                onClick={(e) => {
                    e.preventDefault();
                    navigate({ name: 'setup', step: 1 });
                }}
            >
                Change my choices
            </a>
            {canInstall ? <Button onClick={() => void install()}>Install LezWatch.TV</Button> : null}
        </main>
    );
}
