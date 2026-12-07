import { useEffect, useState } from 'react';
import { getSettings, saveSettings, type Settings } from '../../store';
import { loadCatalogue, OfflineError } from '../data';
import { Alert } from '../design';
import { useReport } from '../errors';
import { navigate } from '../router';
import type { Catalogue } from '../types';
import { TermList } from '../ui/TermList';
import { cleanTerms } from './logic';
import { SetupLayout } from './SetupLayout';

export function Tropes() {
    const report = useReport();
    const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
    const [offline, setOffline] = useState(false);
    const [choices, setChoices] = useState<Settings['tropes']>({});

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

    const values = Object.values(choices);
    const included = values.filter((v) => v === 'include').length;
    const excluded = values.filter((v) => v === 'exclude').length;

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
            <TermList
                dictionary={catalogue.terms.tropes}
                choices={choices}
                noun="tropes"
                onChange={setChoices}
            />
        </SetupLayout>
    );
}
