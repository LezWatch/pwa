import { useEffect, useMemo, useRef, useState } from 'react';
import { getSettings, setLiked, type Settings } from '../../store';
import { loadCatalogue, OfflineError } from '../data';
import { Alert } from '../design';
import { useReport } from '../errors';
import { byName } from '../results/filter';
import { ThumbsUpIcon } from '../results/icons';
import { useMarks, type Marks } from '../results/marks';
import { LOVED_FROM_TONIGHT_NEW, navigate } from '../router';
import { TitleSearch } from '../search/TitleSearch';
import type { Catalogue, Show } from '../types';
import { SetupLayout } from './SetupLayout';

/** Below this many picks, a line says more would help. It never blocks Continue. */
const ENOUGH = 3;

const HINT = 'Pick 3 or more for better suggestions.';

/**
 * Setup step 4: shows the person has watched and liked, marked Liked on this phone.
 * Never a rating, so these taps don't count toward anyone's viewer score.
 * After setup it's opened from Settings or Something new, and Done goes back to whichever it was.
 */
export function Loved({ setupComplete }: { setupComplete: boolean }) {
    const report = useReport();
    const marks = useMarks();
    const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
    const [settings, setSettings] = useState<Settings | null>(null);
    const [offline, setOffline] = useState(false);
    const [query, setQuery] = useState('');
    // This visit's taps, laid over the marks read on mount.
    const [overrides, setOverrides] = useState<ReadonlyMap<number, boolean>>(new Map());
    // Shows a like this visit marked watched. Un-liking leaves them watched, as the store does.
    const [watchedNow, setWatchedNow] = useState<ReadonlySet<number>>(new Set());
    // A ref, so a second click before the re-render still sees the first write.
    const pending = useRef(new Set<number>());

    useEffect(() => {
        let live = true;
        (async () => {
            const s = await getSettings();
            const { data } = await loadCatalogue();
            if (!live) return;
            setSettings(s);
            setCatalogue(data);
        })().catch((e) => {
            if (!live) return;
            if (e instanceof OfflineError) setOffline(true);
            else report(e);
        });
        return () => {
            live = false;
        };
    }, [report]);

    const weLove = useMemo(
        () => (catalogue?.shows ?? []).filter((s) => s.we_love).sort((a, b) => byName.compare(a.title, b.title) || a.id - b.id),
        [catalogue],
    );

    const isLiked = (id: number) => overrides.get(id) ?? marks?.liked.has(id) ?? false;

    // Liked now, from before this visit or during it. A rating decides for a rated show.
    const count = useMemo(() => {
        if (!marks) return 0;
        const ids = new Set(marks.liked);
        for (const [id, on] of overrides) {
            if (marks.rated.has(id)) continue;
            if (on) ids.add(id);
            else ids.delete(id);
        }
        return ids.size;
    }, [marks, overrides]);

    // A show liked now is watched now, so its check follows the tap, and stays after an un-like.
    const shownMarks = useMemo<Marks | null>(() => {
        if (!marks) return null;
        return { ...marks, watched: new Set([...marks.watched, ...watchedNow]) };
    }, [marks, watchedNow]);

    const toggle = (show: Show) => {
        if (!marks || marks.rated.has(show.id) || pending.current.has(show.id)) return;
        const was = isLiked(show.id);
        const put = (on: boolean) => setOverrides((o) => new Map(o).set(show.id, on));
        pending.current.add(show.id);
        put(!was);
        setLiked(show.id, !was)
            .then(() => {
                if (!was) setWatchedNow((w) => new Set(w).add(show.id));
            })
            .catch((e) => {
                put(was);
                report(e);
            })
            .finally(() => pending.current.delete(show.id));
    };

    const leave = () => {
        if (!setupComplete) navigate({ name: 'setup', step: 5 });
        // Something new pushed this entry, so its own is the one behind.
        else if ((history.state as { from?: unknown } | null)?.from === LOVED_FROM_TONIGHT_NEW.from) history.back();
        else navigate({ name: 'settings' }, { replace: true });
    };

    const layout = {
        step: 4 as const,
        title: "Shows you've loved",
        showProgress: !setupComplete,
    };

    if (offline) {
        return (
            <SetupLayout {...layout} onContinue={leave} continueLabel={setupComplete ? 'Done' : 'Continue'} continueDisabled={!setupComplete}>
                <Alert tone="warning" label="Offline">
                    {setupComplete
                        ? "You're offline, and the show list hasn't downloaded yet. Connect to pick shows you've loved."
                        : "You're offline, and the show list hasn't downloaded yet. Connect once to finish setup."}
                </Alert>
            </SetupLayout>
        );
    }
    // The marks too, so no row is drawn without its toggle and no tap is lost.
    if (!catalogue || !settings || !marks) return null;

    return (
        <SetupLayout
            {...layout}
            intro="Find shows you've watched and liked, and tap to mark them. We'll use them to suggest what to watch. Only this phone knows."
            footer={
                <>
                    {count > 0 ? <span className="lw-app-loved__count">{count} liked</span> : null}
                    {count < ENOUGH ? <span className="lw-app-loved__hint">{HINT}</span> : null}
                </>
            }
            onContinue={leave}
            continueLabel={setupComplete ? 'Done' : count === 0 ? 'Skip for now' : 'Continue'}
        >
            <TitleSearch
                catalogue={catalogue}
                availability={null}
                settings={settings}
                marks={shownMarks}
                query={query}
                onQuery={setQuery}
                onPick={() => {}}
                emptyShows={weLove}
                emptyHeading="Shows We Love"
                reasons={false}
                rowLink={false}
                onRowClick={toggle}
                rowAction={(show) => {
                    if (marks.rated.has(show.id)) return <span className="lw-app-loved__rated">Rated</span>;
                    return (
                        <button
                            type="button"
                            className="lw-app-loved__toggle"
                            aria-pressed={isLiked(show.id)}
                            aria-label={`Liked: ${show.title}`}
                            onClick={() => toggle(show)}
                        >
                            <ThumbsUpIcon />
                        </button>
                    );
                }}
            />
        </SetupLayout>
    );
}
