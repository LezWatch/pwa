import { useEffect, useState } from 'react';
import { getSettings, saveSettings, type Settings } from '../../store';
import { loadCatalogue, OfflineError } from '../data';
import { Alert } from '../design';
import { useReport } from '../errors';
import { navigate, type SetupStep } from '../router';
import type { Catalogue } from '../types';
import { TermList } from '../ui/TermList';
import { cleanTerms } from './logic';
import { SetupLayout } from './SetupLayout';

export interface TermStepProps {
    /** Which dictionary and setting this step edits. */
    kind: 'genres' | 'tropes';
    step: SetupStep;
    title: string;
    next: SetupStep;
}

/** A setup step for picking terms: Genres (step 2) and Tropes (step 3). */
export function TermStep({ kind, step, title, next }: TermStepProps) {
    const report = useReport();
    const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
    const [offline, setOffline] = useState(false);
    const [choices, setChoices] = useState<Settings[typeof kind]>({});

    useEffect(() => {
        let live = true;
        (async () => {
            const settings = await getSettings();
            const { data } = await loadCatalogue();
            if (!live) return;
            setCatalogue(data);
            setChoices(cleanTerms(settings[kind], data.terms[kind]));
        })().catch((e) => {
            if (!live) return;
            if (e instanceof OfflineError) setOffline(true);
            else report(e);
        });
        return () => {
            live = false;
        };
    }, [kind, report]);

    const layout = { step, title };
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
    // Nothing picked is a fine answer: every show stays in, so the screen says so.
    const none = included + excluded === 0;
    const one = kind === 'genres' ? 'genre' : 'trope';

    const save = () => {
        saveSettings({ [kind]: cleanTerms(choices, catalogue.terms[kind]) })
            .then(() => navigate({ name: 'setup', step: next }))
            .catch(report);
    };

    return (
        <SetupLayout
            {...layout}
            intro={
                <>
                    Optional. Pick nothing to see every {one}. <strong>Include</strong> means a show must have at
                    least one of your included {kind}. <strong>Exclude</strong> hides any show that has it. Change
                    these any time in Filters.
                </>
            }
            footer={none ? `Showing every ${one}` : `${included} included · ${excluded} excluded`}
            onContinue={save}
            continueLabel={none ? `Continue with every ${one}` : 'Continue'}
        >
            <TermList
                dictionary={catalogue.terms[kind]}
                choices={choices}
                noun={kind}
                onChange={setChoices}
            />
        </SetupLayout>
    );
}
