import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import { listHidden, setHidden, type Settings } from '../../store';
import { loadCatalogue } from '../data';
import { useReport } from '../errors';
import { BottomNav } from '../results/BottomNav';
import { byName } from '../results/filter';
import { BackIcon } from '../results/icons';
import { navigate, routePath } from '../router';

/** Titles by show id, or null when the catalogue can't be loaded. */
type Titles = Map<number, string> | null;

/** The shows marked Not for me, each with an Undo. */
export function NotForMe({ settings }: { settings: Settings }) {
    const report = useReport();
    // Both are undefined until the phone and the catalogue have answered.
    const [ids, setIds] = useState<number[]>();
    const [titles, setTitles] = useState<Titles>();
    const main = useRef<HTMLElement>(null);
    /** The ids of the rows on screen, in order. */
    const order = useRef<number[]>([]);
    /** Where focus goes once an undone row is gone: a row's id, or null for "None yet". */
    const focusNext = useRef<number | null | undefined>(undefined);

    useEffect(() => {
        let live = true;
        listHidden().then(
            (found) => live && setIds(found),
            (e) => live && report(e),
        );
        // Any failure leaves the list usable by id: Undo never needs the catalogue.
        loadCatalogue().then(
            ({ data }) => live && setTitles(new Map(data.shows.map((s) => [s.id, s.title]))),
            () => live && setTitles(null),
        );
        return () => {
            live = false;
        };
    }, [settings, report]);

    const undo = (id: number) => {
        setHidden(id, false).then(() => {
            const at = order.current.indexOf(id);
            if (at === -1) return;
            order.current = order.current.filter((other) => other !== id);
            focusNext.current = order.current[at] ?? order.current[at - 1] ?? null;
            setIds((now) => now?.filter((other) => other !== id));
        }, report);
    };

    // The tapped Undo goes away with its row, so focus moves to a neighbour.
    useLayoutEffect(() => {
        const next = focusNext.current;
        if (next === undefined) return;
        focusNext.current = undefined;
        main.current?.querySelector<HTMLElement>(next === null ? '[data-none]' : `[data-undo="${next}"]`)?.focus();
    }, [ids]);

    const openShow = (id: number) => (e: MouseEvent) => {
        // A new tab or window is the browser's to open.
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate({ name: 'show', id });
    };

    const rows =
        ids && titles !== undefined
            ? ids
                  .map((id) => ({
                      id,
                      title: titles ? (titles.get(id) ?? 'A show no longer listed') : `Show #${id}`,
                      listed: titles?.has(id) === true,
                  }))
                  // Listed shows by name; the rest keep their id order, after them.
                  .sort((x, y) =>
                      x.listed && y.listed
                          ? byName.compare(x.title, y.title) || x.id - y.id
                          : Number(y.listed) - Number(x.listed),
                  )
            : null;
    order.current = rows?.map((row) => row.id) ?? [];

    return (
        <main className="lw-app-settings lw-app-has-nav" ref={main}>
            <header className="lw-app-show__top">
                <a
                    href="/settings"
                    className="lw-app-show__back"
                    aria-label="Back to Settings"
                    onClick={(e) => {
                        e.preventDefault();
                        navigate({ name: 'settings' });
                    }}
                >
                    <BackIcon />
                </a>
                <img className="lw-app-home__logo" src={logo} alt="LezWatch.TV" />
                <h1 className="lw-app-home__title">Not for me</h1>
            </header>

            {ids?.length === 0 ? (
                <p tabIndex={-1} data-none>
                    None yet
                </p>
            ) : rows ? (
                <>
                    {titles === null ? (
                        <p>Show titles aren't available right now</p>
                    ) : null}
                    <ul className="lw-app-settings__list">
                        {rows.map((row) => (
                            <li key={row.id} className="lw-app-settings__row">
                                {row.listed ? (
                                    <a
                                        href={routePath({ name: 'show', id: row.id })}
                                        className="lw-app-settings__text lw-app-settings__name lw-app-settings__show"
                                        onClick={openShow(row.id)}
                                    >
                                        {row.title}
                                    </a>
                                ) : (
                                    <span className="lw-app-settings__text lw-app-settings__name">{row.title}</span>
                                )}
                                {/* A plain button: the design system's doesn't pass on aria-label. */}
                                <button
                                    type="button"
                                    className="lw-btn lw-btn--outline"
                                    aria-label={`Undo Not for me for ${row.title}`}
                                    data-undo={row.id}
                                    onClick={() => undo(row.id)}
                                >
                                    Undo
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            ) : null}

            <BottomNav current="not-for-me" />
        </main>
    );
}
