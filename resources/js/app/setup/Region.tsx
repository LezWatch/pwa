import { useEffect, useMemo, useState } from "react";
import { getSettings, saveSettings } from "../../store";
import { loadAvailability, OfflineError } from "../data";
import { Alert, Field } from "../design";
import { useReport } from "../errors";
import { navigate, regionOpener } from "../router";
import { RestoreSheet } from "./RestoreSheet";
import type { Availability } from "../types";
import { ToggleTile } from "../ui/ToggleTile";
import {
    cleanServices,
    defaultRegion,
    letterMarks,
    matchesSearch,
    regionOptions,
    serviceGrid,
    tmdbLanguage,
} from "./logic";
import { SetupLayout } from "./SetupLayout";
import { deviceLanguages, deviceTimeZone } from "./device";

const PLACEHOLDER = "Choose a country";

// The credit TMDB and JustWatch require wherever availability is shown. Links, not requests.
const TMDB = "https://www.themoviedb.org/";
const JUSTWATCH = "https://www.justwatch.com/";

interface Loaded {
    availability: Availability;
    region: string | null;
    services: string[];
    setupComplete: boolean;
}

export function Region() {
    const report = useReport();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [offline, setOffline] = useState(false);
    // Known from the settings alone, so the offline screen can tell setup from a later visit.
    const [setupComplete, setSetupComplete] = useState(false);
    const [region, setRegion] = useState<string | null>(null);
    const [picked, setPicked] = useState<string[]>([]);
    const [showAll, setShowAll] = useState(false);
    const [query, setQuery] = useState("");
    const [restoring, setRestoring] = useState(false);

    useEffect(() => {
        let live = true;
        (async () => {
            const settings = await getSettings();
            if (live) setSetupComplete(settings.setupComplete);
            const { data } = await loadAvailability();
            const saved =
                settings.region !== null && settings.region in data.regions
                    ? settings.region
                    : null;
            const initial =
                saved ??
                defaultRegion(data, {
                    timeZone: deviceTimeZone(),
                    languages: deviceLanguages(),
                });
            const services = cleanServices(settings.services, data, initial);
            if (!live) return;
            setLoaded({
                availability: data,
                region: initial,
                services,
                setupComplete: settings.setupComplete,
            });
            setRegion(initial);
            setPicked(services);
            // A saved pick outside the region's own list needs its tile visible.
            setShowAll(
                initial !== null &&
                    services.some(
                        (s) => !serviceGrid(data, initial).grid.includes(s),
                    ),
            );
        })().catch((e) => {
            if (!live) return;
            if (e instanceof OfflineError) setOffline(true);
            else report(e);
        });
        return () => {
            live = false;
        };
    }, [report]);

    const availability = loaded?.availability ?? null;
    const regions = useMemo(
        () => (availability ? regionOptions(availability) : []),
        [availability],
    );

    if (offline) {
        return (
            <SetupLayout
                step={1}
                title="Where are you watching?"
                onContinue={() => {}}
                continueLabel={setupComplete ? "Save" : "Continue"}
                continueDisabled
                showProgress={!setupComplete}
            >
                <Alert tone="warning" label="Offline">
                    {setupComplete
                        ? "You're offline, so the list of countries and services can't load. Connect to change your region."
                        : "You're offline, and the show list hasn't downloaded yet. Connect once to finish setup."}
                </Alert>
            </SetupLayout>
        );
    }
    if (!availability) return null;

    const { grid, rest } = region
        ? serviceGrid(availability, region)
        : { grid: [], rest: [] };
    // A search looks through every service, so one outside the country's list is still found.
    const searching = query.trim() !== "";
    const slugs = searching
        ? [...grid, ...rest].filter((s) =>
              matchesSearch(availability.services[s].name, query),
          )
        : showAll
          ? [...grid, ...rest]
          : grid;
    // Marks are worked out over the whole list, so they don't change when "Show all" opens.
    const allMarks = letterMarks(
        [...grid, ...rest].map((s) => availability.services[s].name),
    );
    const markOf = (slug: string) => allMarks[[...grid, ...rest].indexOf(slug)];

    const changeRegion = (code: string | null) => {
        setRegion(code);
        if (!code) return;
        const next = serviceGrid(availability, code);
        // A country change keeps only picks in the new region's own list, even with "Show all" open.
        setPicked((p) => p.filter((s) => next.grid.includes(s)));
    };

    const toggle = (slug: string) =>
        setPicked((p) =>
            p.includes(slug) ? p.filter((s) => s !== slug) : [...p, slug],
        );

    const save = () => {
        if (!region || picked.length === 0) return;
        saveSettings({ region, services: picked })
            // After setup, Save swaps this entry back to the screen that opened Region, so Back doesn't reopen it.
            .then(() =>
                loaded?.setupComplete
                    ? navigate({ name: regionOpener() }, { replace: true })
                    : navigate({ name: "setup", step: 2 }),
            )
            .catch(report);
    };

    return (
        <SetupLayout
            step={1}
            title="Where are you watching?"
            intro="Pick your country and at least one service you have. We'll only list shows you can stream."
            onContinue={save}
            continueLabel={loaded?.setupComplete ? "Save" : "Continue"}
            continueDisabled={region === null || picked.length === 0}
            showProgress={!loaded?.setupComplete}
        >
            {loaded?.setupComplete === false ? (
                <button
                    type="button"
                    className="lw-app-linkbtn"
                    onClick={() => setRestoring(true)}
                >
                    Have a backup? Restore it
                </button>
            ) : null}
            <Field
                id="region"
                label="Country"
                kind="select"
                options={[PLACEHOLDER, ...regions.map((r) => r.name)]}
                value={region ? availability.regions[region].name : PLACEHOLDER}
                onChange={(e) => {
                    const name = e.target.value as string;
                    changeRegion(
                        regions.find((r) => r.name === name)?.code ?? null,
                    );
                }}
            />
            {region ? (
                <>
                    <h2 className="lw-app-setup__h2">
                        Your streaming services
                    </h2>
                    <Field
                        id="service-search"
                        label="Search services"
                        kind="search"
                        placeholder="Search services"
                        value={query}
                        onChange={(e) => setQuery(e.target.value as string)}
                    />
                    {searching && slugs.length === 0 ? (
                        <p className="lw-app-small" role="status">
                            No services match “{query.trim()}”.
                        </p>
                    ) : null}
                    <div className="lw-app-grid">
                        {slugs.map((slug) => (
                            <ToggleTile
                                key={slug}
                                mark={markOf(slug)}
                                label={availability.services[slug].name}
                                pressed={picked.includes(slug)}
                                onToggle={() => toggle(slug)}
                            />
                        ))}
                    </div>
                    {!searching && !showAll && rest.length > 0 ? (
                        <button
                            type="button"
                            className="lw-app-linkbtn"
                            onClick={() => setShowAll(true)}
                        >
                            Show all services
                        </button>
                    ) : null}
                </>
            ) : null}
            <Alert tone="info" label="On this device">
                No account and no sign-in. Your filters, watched list, liked
                shows and Not for me list stay on your phone. If you rate a show,
                we send only the rating and an anonymous key. No name, no email.
            </Alert>
            <p className="lw-app-small">
                Powered by{" "}
                <a
                    href={`${TMDB}?language=${tmdbLanguage(region, deviceLanguages())}`}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    TMDB
                </a>{" "}
                and{" "}
                <a href={JUSTWATCH} target="_blank" rel="noopener noreferrer">
                    JustWatch
                </a>
            </p>
            {restoring ? (
                <RestoreSheet onClose={() => setRestoring(false)} />
            ) : null}
        </SetupLayout>
    );
}
