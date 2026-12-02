import { useCallback, useEffect, useState } from 'react';
import { getSettings, onWiped, StoreWipedError, type Settings } from '../store';
import { Alert, Button } from './design';
import { ReportContext } from './errors';
import { reload } from './reload';
import { resolveRoute, routePath, useRoute } from './router';
import { Home } from './screens/Home';
import { Setup } from './screens/Setup';

export function App() {
    const route = useRoute();
    const [settings, setSettings] = useState<Settings | null>(null);
    const [error, setError] = useState<Error | null>(null);
    const [attempt, setAttempt] = useState(0);

    const report = useCallback((e: unknown) => {
        if (e instanceof StoreWipedError) {
            reload();
            return;
        }
        setError(e instanceof Error ? e : new Error(String(e)));
    }, []);

    useEffect(() => onWiped(reload), []);

    // Re-read on every navigation, so each screen starts from what was saved.
    useEffect(() => {
        let live = true;
        getSettings().then(
            (s) => live && setSettings(s),
            (e) => live && report(e),
        );
        return () => {
            live = false;
        };
    }, [route, attempt, report]);

    const resolved = settings ? resolveRoute(route, settings) : null;
    const path = resolved ? routePath(resolved) : null;
    useEffect(() => {
        if (path !== null && path !== location.pathname) history.replaceState(null, '', path);
    }, [path]);

    if (error) {
        return (
            <main>
                <Alert tone="danger" label="Something went wrong">
                    Something went wrong, and nothing was lost. Try again.
                </Alert>
                <Button
                    onClick={() => {
                        setError(null);
                        setAttempt((n) => n + 1);
                    }}
                >
                    Try again
                </Button>
            </main>
        );
    }
    if (!settings || !resolved) return null;

    return (
        <ReportContext.Provider value={report}>
            {resolved.name === 'home' ? (
                <Home key={attempt} settings={settings} />
            ) : (
                <Setup key={attempt} step={resolved.step} />
            )}
        </ReportContext.Provider>
    );
}
