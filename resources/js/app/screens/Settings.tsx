import { useEffect, useRef, useState } from 'react';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import { getUsageCounts, listHidden, setUsageCounts, type Settings as SavedSettings } from '../../store';
import { loadAvailability } from '../data';
import { Alert, Button } from '../design';
import { useReport } from '../errors';
import { BottomNav } from '../results/BottomNav';
import { headerLine } from '../results/labels';
import { ChevronIcon, DownloadIcon, GlobeIcon, ThumbsUpIcon, TrashIcon, UploadIcon, XIcon } from '../results/icons';
import { readMarks } from '../results/marks';
import { navigate } from '../router';
import { DeleteDialog } from '../settings/DeleteDialog';
import { ExportSheet } from '../settings/ExportSheet';
import { RestoreSheet } from '../setup/RestoreSheet';
import { Switch } from '../ui/Switch';

/** The privacy notes on LezWatch.TV, which cover the usage counts too. */
export const PRIVACY_URL = 'https://lezwatchtv.com/web-apps/privacy/';

type Open = 'export' | 'import' | 'delete' | null;

export function Settings({ settings }: { settings: SavedSettings }) {
    const [line, setLine] = useState<string | null>(null);
    const [open, setOpen] = useState<Open>(null);
    const [saved, setSaved] = useState(false);
    // "Send anonymous usage counts": null until the phone has answered, so it never shows the wrong state.
    const [usage, setUsage] = useState<boolean | null>(null);
    const report = useReport();
    // How many shows are marked Not for me: null until the phone has answered.
    const [hidden, setHiddenCount] = useState<number | null>(null);
    // How many shows are liked (a Liked mark, or rated Like or Love): null until the phone has answered.
    const [liked, setLikedCount] = useState<number | null>(null);
    // Focus goes back to whatever opened a sheet or the dialog.
    const opener = useRef<HTMLElement | null>(null);

    useEffect(() => {
        let live = true;
        // The same line Shows has. It's a nicety: offline, or on any failure, the row just has no second line.
        loadAvailability().then(
            ({ data }) => live && setLine(headerLine(data, settings)),
            () => {},
        );
        return () => {
            live = false;
        };
    }, [settings]);

    useEffect(() => {
        let live = true;
        getUsageCounts().then(
            (on) => live && setUsage(on),
            (e) => live && report(e),
        );
        return () => {
            live = false;
        };
    }, [report]);

    useEffect(() => {
        let live = true;
        readMarks().then(
            (m) => live && setLikedCount(m.liked.size),
            (e) => live && report(e),
        );
        return () => {
            live = false;
        };
    }, [report]);

    useEffect(() => {
        let live = true;
        listHidden().then(
            (ids) => live && setHiddenCount(ids.length),
            (e) => live && report(e),
        );
        return () => {
            live = false;
        };
    }, [report]);

    const toggleUsage = (on: boolean) => {
        setUsage(on);
        setUsageCounts(on).catch((e) => {
            setUsage(!on);
            report(e);
        });
    };

    useEffect(() => {
        if (open !== null || !opener.current) return;
        opener.current.focus();
        opener.current = null;
    }, [open]);

    const show = (which: Exclude<Open, null>) => {
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setOpen(which);
    };
    const close = () => setOpen(null);

    return (
        <main className="lw-app-settings lw-app-has-nav">
            <header className="lw-app-home__top">
                <img className="lw-app-home__logo" src={logo} alt="LezWatch.TV" />
                <h1 className="lw-app-home__title">Settings</h1>
            </header>

            <a
                href="/setup/1"
                className="lw-app-settings__row"
                onClick={(e) => {
                    e.preventDefault();
                    navigate({ name: 'setup', step: 1 }, { state: { from: 'settings' } });
                }}
            >
                <span className="lw-app-settings__icon">
                    <GlobeIcon />
                </span>
                <span className="lw-app-settings__text">
                    <span className="lw-app-settings__name">Region and services</span>
                    {line ? <span className="lw-app-settings__sub">{line}</span> : null}
                </span>
                <ChevronIcon />
            </a>

            <a
                href="/setup/4"
                className="lw-app-settings__row"
                onClick={(e) => {
                    e.preventDefault();
                    navigate({ name: 'setup', step: 4 }, { state: { from: 'settings' } });
                }}
            >
                <span className="lw-app-settings__icon">
                    <ThumbsUpIcon />
                </span>
                <span className="lw-app-settings__text">
                    <span className="lw-app-settings__name">Shows you've loved</span>
                    {liked !== null ? (
                        <span className="lw-app-settings__sub">{liked === 0 ? 'None yet' : `${liked} liked`}</span>
                    ) : null}
                </span>
                <ChevronIcon />
            </a>

            <a
                href="/settings/not-for-me"
                className="lw-app-settings__row"
                onClick={(e) => {
                    e.preventDefault();
                    navigate({ name: 'not-for-me' });
                }}
            >
                <span className="lw-app-settings__icon">
                    <XIcon />
                </span>
                <span className="lw-app-settings__text">
                    <span className="lw-app-settings__name">
                        {hidden === null ? 'Not for me' : `Not for me (${hidden})`}
                    </span>
                    {hidden === 0 ? <span className="lw-app-settings__sub">None yet</span> : null}
                </span>
                <ChevronIcon />
            </a>

            <section className="lw-app-settings__card" aria-labelledby="backup-title">
                <h2 id="backup-title" className="lw-app-setup__h2">
                    Backup
                </h2>
                <div className="lw-app-settings__pair">
                    <Button variant="outline" onClick={() => show('export')}>
                        <DownloadIcon /> Export
                    </Button>
                    <Button variant="outline" onClick={() => show('import')}>
                        <UploadIcon /> Import
                    </Button>
                </div>
                <p className="lw-app-small">
                    Your backup is encrypted with a passphrase you choose. We can't recover it if you forget it.
                </p>
                {saved ? (
                    <div role="status">
                        <Alert tone="success" label="Saved">
                            Backup saved.
                        </Alert>
                    </div>
                ) : null}
            </section>

            <section className="lw-app-settings__card" aria-labelledby="usage-title">
                <h2 id="usage-title" className="lw-app-setup__h2">
                    Usage counts
                </h2>
                <Switch
                    label="Send anonymous usage counts"
                    description="Once a week: the app version, whether it's on your Home Screen, and which features you used, never what you chose."
                    checked={usage === true}
                    disabled={usage === null}
                    onChange={toggleUsage}
                />
                <p className="lw-app-small">
                    Off unless you turn it on. It helps us see what to build next, and whether an update broke something.{' '}
                    <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">
                        What's sent
                        <span className="lw-app-visually-hidden"> (opens in a new tab)</span>
                    </a>
                </p>
            </section>

            <section className="lw-app-settings__card lw-app-settings__card--danger" aria-labelledby="data-title">
                <h2 id="data-title" className="lw-app-setup__h2">
                    Your data
                </h2>
                <button type="button" className="lw-app-danger" onClick={() => show('delete')}>
                    <TrashIcon /> Delete my data
                </button>
            </section>

            <BottomNav current="settings" />

            {open === 'export' ? (
                <ExportSheet
                    onClose={close}
                    onSaved={() => {
                        close();
                        setSaved(true);
                    }}
                />
            ) : null}
            {open === 'import' ? <RestoreSheet afterSetup onClose={close} /> : null}
            {open === 'delete' ? <DeleteDialog onClose={close} /> : null}
        </main>
    );
}
