import { version } from '../../../../package.json';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import { BottomNav } from '../results/BottomNav';

const ISSUES = 'https://github.com/LezWatch/pwa/issues/new';
const PRIVACY = 'https://github.com/LezWatch/pwa/blob/production/docs/privacy/ratings.md';

/**
 * A new GitHub issue with a title and body started. It carries the app's version and nothing
 * else: no settings, filters, watched list, ratings or key. The server is never involved.
 */
export function feedbackUrl(appVersion: string = version): string {
    const body = `What happened, or what's your idea?\n\n\n\nApp version: ${appVersion}\n`;
    return `${ISSUES}?${new URLSearchParams({ title: 'Feedback: ', body })}`;
}

/** Opens in the browser, never in the app's window, and tells GitHub nothing about this page. */
const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
// The space sits outside the hidden span: accessible names trim each element's own text.
const newTab = (
    <>
        {' '}
        <span className="lw-app-visually-hidden">(opens in a new tab)</span>
    </>
);

export function Help() {
    return (
        <main className="lw-app-settings lw-app-has-nav">
            <header className="lw-app-home__top">
                <img className="lw-app-home__logo" src={logo} alt="LezWatch.TV" />
                <h1 className="lw-app-home__title">Help</h1>
            </header>

            <section className="lw-app-settings__card" aria-labelledby="help-what">
                <h2 id="help-what" className="lw-app-setup__h2">
                    What is this app?
                </h2>
                <p>
                    It finds shows from the LezWatch.TV catalogue that you can watch where you live. Pick your region
                    and streaming services, then filter by genre and trope, and hide content you'd rather not see.
                </p>
            </section>

            <section className="lw-app-settings__card" aria-labelledby="help-who">
                <h2 id="help-who" className="lw-app-setup__h2">
                    Who made this?
                </h2>
                <p>The LezWatch.TV team. The app's code is public, in the LezWatch/pwa repository on GitHub.</p>
            </section>

            <section className="lw-app-settings__card" aria-labelledby="help-data">
                <h2 id="help-data" className="lw-app-setup__h2">
                    Data retention
                </h2>
                <p>
                    Your region, services, filters, watched list and ratings are kept on this phone. There are no
                    accounts. Nothing is sent to us unless you rate a show.
                </p>
                <p>
                    When you rate, your phone sends the rating with an anonymous key it made. The server keeps that
                    key, when it was added, and one current rating per show. It doesn't store your IP address, name,
                    email or device ID, or your past ratings.
                </p>
                <p>
                    Ratings and the key stay until you tap Delete my data in Settings. That deletes them from the
                    server at once, then clears this phone. Copies can stay in server backups until those backups
                    age out.
                </p>
                <p>
                    To stop floods, the server counts requests per address for up to two hours, under a hash, not the
                    address itself. The web server in front of the app keeps its own access log, with addresses and
                    times.
                </p>
                <p>
                    On iPhone, Safari can clear a site's data after about a week without use unless the app is on
                    your Home Screen. An encrypted backup, from Settings, lets you restore it.
                </p>
                <p className="lw-app-small">
                    <a href={PRIVACY} {...external}>
                        The full privacy notes
                        {newTab}
                    </a>
                </p>
            </section>

            <section className="lw-app-settings__card" aria-labelledby="help-ratings">
                <h2 id="help-ratings" className="lw-app-setup__h2">
                    What are ratings for?
                </h2>
                <p>
                    Ratings show how viewers felt about a show. Once enough people have rated one, its page shows the
                    result as a face. They don't change LezWatch.TV's own score for the show.
                </p>
                <p>
                    You can rate a show once you've marked it as watched. Each phone has one rating per show: rating
                    again replaces it, and un-marking a show as watched takes it back.
                </p>
            </section>

            <section className="lw-app-settings__card" aria-labelledby="help-feedback">
                <h2 id="help-feedback" className="lw-app-setup__h2">
                    Submit feedback
                </h2>
                <p>
                    Found a bug, or have an idea? Tell us on GitHub. You'll need a GitHub account, and what you write
                    there is public. The form starts with the app's version, and nothing else from this phone.
                </p>
                <a href={feedbackUrl()} className="lw-btn lw-btn--outline lw-app-show__wide" {...external}>
                    Send feedback on GitHub
                    {newTab}
                </a>
            </section>

            <BottomNav current="help" />
        </main>
    );
}
