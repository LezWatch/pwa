import { useCallback, useEffect, useState } from 'react';
import { flushUsage, getSettings, noteError, onWiped, StoreWipedError, type Settings } from '../store';
import { Alert, Button } from './design';
import { errorKind } from './errorKind';
import { ReportContext } from './errors';
import { goToNewAddress, onOldAddress } from './move';
import { MoveNotice } from './MoveNotice';
import { reload } from './reload';
import { navigate, parseRoute, resolveRoute, routePath, useRoute, type Route } from './router';
import { Help } from './screens/Help';
import { Home } from './screens/Home';
import { NotForMe } from './screens/NotForMe';
import { Search } from './screens/Search';
import { Settings as SettingsScreen } from './screens/Settings';
import { Setup } from './screens/Setup';
import { ShowDetail } from './screens/ShowDetail';
import { Tonight } from './screens/Tonight';
import { TonightNew } from './screens/TonightNew';
import { TonightRewatch } from './screens/TonightRewatch';

/*
 * Contract for screens: call `saveSettings(patch)`, then `navigate(next)`.
 * App keeps each read of the settings together with the route it was read
 * for. It only resolves redirects once the settings were read after the
 * latest navigation; until then it renders nothing, so stale settings never
 * cause a redirect or a flash of the wrong screen. A redirect is a replacing
 * `navigate`, so the route state follows the URL and the settings are read
 * again for the step the person lands on.
 */
interface Read {
    route: Route;
    settings: Settings;
}

export function App() {
    const route = useRoute();
    const path = routePath(route);
    const [read, setRead] = useState<Read | null>(null);
    const [error, setError] = useState<Error | null>(null);
    const [attempt, setAttempt] = useState(0);

    const report = useCallback((e: unknown) => {
        if (e instanceof StoreWipedError) {
            reload();
            return;
        }
        // Only the kind, and only if the person turned the usage counts on.
        void noteError(errorKind(e));
        setError(e instanceof Error ? e : new Error(String(e)));
    }, []);

    useEffect(() => onWiped(reload), []);

    // The usage counts (#171) go once the store has been read. Coming back to the app, or
    // back online, tries again: iOS often resumes a Home Screen app rather than reopening it.
    const storeRead = read !== null;
    useEffect(() => {
        if (!storeRead) return;
        void flushUsage();
        const onVisible = () => {
            if (document.visibilityState === 'visible') void flushUsage();
        };
        const onOnline = () => void flushUsage();
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('online', onOnline);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('online', onOnline);
        };
    }, [storeRead]);

    // Re-read on every navigation, so each screen starts from what was saved.
    useEffect(() => {
        let live = true;
        const forRoute = parseRoute(path) ?? { name: 'tonight' as const };
        getSettings().then(
            (settings) => live && setRead({ route: forRoute, settings }),
            (e) => live && report(e),
        );
        return () => {
            live = false;
        };
    }, [path, attempt, report]);

    const fresh = read !== null && routePath(read.route) === path;
    const resolved = read ? resolveRoute(read.route, read.settings) : null;
    const resolvedPath = resolved ? routePath(resolved) : null;
    useEffect(() => {
        if (!fresh || resolvedPath === null || resolvedPath === location.pathname) return;
        const target = parseRoute(resolvedPath);
        if (target) navigate(target, { replace: true });
    }, [fresh, resolvedPath]);

    // On the old address with setup not done there's nothing to move: go straight to the new one.
    const leaving = read !== null && fresh && onOldAddress() && !read.settings.setupComplete;
    useEffect(() => {
        if (leaving) goToNewAddress();
    }, [leaving]);

    if (error) {
        return (
            <main>
                <Alert tone="danger" label="Something went wrong">
                    Something went wrong. Try again.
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
    // A pending redirect renders nothing too: the screen waits for the read of the route it lands on.
    if (!read || !resolved || !fresh || resolvedPath !== path || leaving) return null;

    return (
        <ReportContext.Provider value={report}>
            {onOldAddress() ? <MoveNotice /> : null}
            {resolved.name === 'tonight' ? (
                <Tonight key={attempt} settings={read.settings} />
            ) : resolved.name === 'tonight-new' ? (
                <TonightNew key={attempt} settings={read.settings} />
            ) : resolved.name === 'tonight-rewatch' ? (
                <TonightRewatch key={attempt} settings={read.settings} />
            ) : resolved.name === 'shows' ? (
                <Home key={attempt} settings={read.settings} />
            ) : resolved.name === 'settings' ? (
                <SettingsScreen key={attempt} settings={read.settings} />
            ) : resolved.name === 'not-for-me' ? (
                <NotForMe key={attempt} settings={read.settings} />
            ) : resolved.name === 'help' ? (
                <Help key={attempt} />
            ) : resolved.name === 'search' ? (
                <Search key={attempt} settings={read.settings} />
            ) : resolved.name === 'show' ? (
                <ShowDetail key={`${attempt}-${resolved.id}`} id={resolved.id} settings={read.settings} />
            ) : (
                <Setup key={attempt} step={resolved.step} settings={read.settings} />
            )}
        </ReportContext.Provider>
    );
}
