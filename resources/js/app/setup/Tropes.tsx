import { useEffect, useMemo, useState } from 'react';
import { getSettings, saveSettings, type Settings } from '../../store';
import { loadCatalogue, OfflineError } from '../data';
import { Alert, Field } from '../design';
import { useReport } from '../errors';
import { navigate } from '../router';
import type { Catalogue } from '../types';
import { TriState, type TriValue } from '../ui/TriState';
import { cleanTerms, matchesSearch, termList } from './logic';
import { SetupLayout } from './SetupLayout';

const FIRST = 8;

export function Tropes() {
    const report = useReport();
    const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
    const [offline, setOffline] = useState(false);
    const [choices, setChoices] = useState<Settings['tropes']>({});
    const [query, setQuery] = useState('');
    const [showAll, setShowAll] = useState(false);

    useEffect(() => {
        let live = true;
        (async () => {
            const settings = await getSettings();
            const { data } = await loadCatalogue();
            if (!live) return;
            setCatalogue(data);
            setChoices(cleanTerms(settings.tropes, data.terms.tropes));
        })().catch((e) => {
            if (!live) return;
            if (e instanceof OfflineError) setOffline(true);
            else report(e);
        });
        return () => {
            live = false;
        };
    }, [report]);

    const all = useMemo(() => (catalogue ? termList(catalogue.terms.tropes) : []), [catalogue]);

    const layout = { step: 2 as const, title: 'Choose your tropes' };
    if (offline) {
        return (
            <SetupLayout {...layout} onContinue={() => {}} continueDisabled>
                <Alert tone="warning" label="Offline">
                    You're offline, and the show list hasn't downloaded yet. Connect once to finish setup.
                </Alert>
            </SetupLayout>
        );
    }
    if (!catalogue) return null;

    const searching = query.trim() !== '';
    const matches = searching ? all.filter((t) => matchesSearch(t.name, query)) : all;
    const visible = searching || showAll ? matches : matches.slice(0, FIRST);
    const values = Object.values(choices);
    const included = values.filter((v) => v === 'include').length;
    const excluded = values.filter((v) => v === 'exclude').length;

    const choose = (id: number, value: TriValue) =>
        setChoices((c) => {
            const next = { ...c };
            if (value === 'any') delete next[id];
            else next[id] = value;
            return next;
        });

    const save = () => {
        saveSettings({ tropes: cleanTerms(choices, catalogue.terms.tropes) })
            .then(() => navigate({ name: 'setup', step: 3 }))
            .catch(report);
    };

    return (
        <SetupLayout
            {...layout}
            intro={
                <>
                    <strong>Include</strong> means a show must have at least one of your included tropes.{' '}
                    <strong>Exclude</strong> hides any show that has it. Leave the rest as Any.
                </>
            }
            footer={`${included} included · ${excluded} excluded`}
            onContinue={save}
        >
            <Field
                id="trope-search"
                label="Search tropes"
                kind="search"
                placeholder="Search tropes"
                value={query}
                onChange={(e) => setQuery(e.target.value as string)}
            />
            <div className="lw-app-rows">
                {visible.map((t) => (
                    <div className="lw-app-row" key={t.id}>
                        <span className="lw-app-row__name">{t.name}</span>
                        <TriState
                            name={`trope-${t.id}`}
                            label={t.name}
                            value={choices[t.id] ?? 'any'}
                            onChange={(v) => choose(t.id, v)}
                        />
                    </div>
                ))}
            </div>
            {!searching && !showAll && matches.length > FIRST ? (
                <button type="button" className="lw-app-linkbtn" onClick={() => setShowAll(true)}>
                    Show all tropes
                </button>
            ) : null}
        </SetupLayout>
    );
}
