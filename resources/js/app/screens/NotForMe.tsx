import { useEffect, useState } from 'react';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import { listHidden, setHidden, type Settings } from '../../store';
import { loadCatalogue } from '../data';
import { useReport } from '../errors';
import { BottomNav } from '../results/BottomNav';
import { byName } from '../results/filter';
import { BackIcon } from '../results/icons';
import { navigate } from '../router';

/** Titles by show id, or null when the catalogue can't be loaded. */
type Titles = Map<number, string> | null;

/** The shows marked Not for me, each with an Undo. */
export function NotForMe({ settings }: { settings: Settings }) {
    const report = useReport();
    // Both are undefined until the phone and the catalogue have answered.
    const [ids, setIds] = useState<number[]>();
    const [titles, setTitles] = useState<Titles>();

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
        setHidden(id, false).then(() => setIds((now) => now?.filter((other) => other !== id)), report);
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

    return (
        <main className="lw-app-settings lw-app-has-nav">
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
                <p>None yet</p>
            ) : rows ? (
                <>
                    {titles === null ? (
                        <p>Show titles aren't available right now</p>
                    ) : null}
                    <ul className="lw-app-settings__list">
                        {rows.map((row) => (
                            <li key={row.id} className="lw-app-settings__row">
                                <span className="lw-app-settings__text lw-app-settings__name">{row.title}</span>
                                {/* A plain button: the design system's doesn't pass on aria-label. */}
                                <button
                                    type="button"
                                    className="lw-btn lw-btn--outline"
                                    aria-label={`Undo Not for me for ${row.title}`}
                                    onClick={() => undo(row.id)}
                                >
                                    Undo
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            ) : null}

            <BottomNav current="settings" />
        </main>
    );
}
