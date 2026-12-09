import { useEffect } from 'react';
import { version } from '../../../../package.json';
import { noteFeature } from '../../store';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import source from '../content/help.md?raw';
import { parseSections, type Inline } from '../content/markdown';
import { BottomNav } from '../results/BottomNav';

/**
 * The feedback form on LezWatch.TV. Name and email are optional there, so nobody has to say who
 * they are. The link carries nothing from this phone, not even the app version: the version is
 * shown under the button for people to copy in if they want.
 */
export const FEEDBACK_URL = 'https://lezwatchtv.com/web-apps/#feedback';

/** Opens in the browser, never in the app's window, and tells the other site nothing about this page. */
const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
// The space sits outside the hidden span: accessible names trim each element's own text.
const newTab = (
    <>
        {' '}
        <span className="lw-app-visually-hidden">(opens in a new tab)</span>
    </>
);

// The copy lives in content/help.md, so it can change without touching this file.
const sections = parseSections(source);

const inline = (part: Inline, i: number) =>
    'href' in part ? (
        <a key={i} href={part.href} {...external}>
            {part.text}
            {newTab}
        </a>
    ) : (
        part.text
    );

export function Help() {
    useEffect(() => {
        void noteFeature('help');
    }, []);

    return (
        <main className="lw-app-settings lw-app-has-nav">
            <header className="lw-app-home__top">
                <img className="lw-app-home__logo" src={logo} alt="LezWatch.TV" />
                <h1 className="lw-app-home__title">Help</h1>
            </header>

            {sections.map((section, s) => (
                <section key={s} className="lw-app-settings__card" aria-labelledby={`help-${s}`}>
                    <h2 id={`help-${s}`} className="lw-app-setup__h2">
                        {section.heading}
                    </h2>
                    {section.paragraphs.map((p, i) => (
                        <p key={i}>{p.map(inline)}</p>
                    ))}
                    {/* Feedback is last (#130), so its button goes under the last section. */}
                    {s === sections.length - 1 ? (
                        <>
                            <a href={FEEDBACK_URL} className="lw-btn lw-btn--outline lw-app-show__wide" {...external}>
                                Send feedback
                                {newTab}
                            </a>
                            <p className="lw-app-show__hint lw-app-small">App version {version}</p>
                        </>
                    ) : null}
                </section>
            ))}

            <BottomNav current="help" />
        </main>
    );
}
