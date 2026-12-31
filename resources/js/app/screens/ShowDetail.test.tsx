// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import {
    defaultSettings,
    getRating,
    isHidden,
    isLiked,
    isOnWatchList,
    isWatched,
    listWatched,
    noteFeature,
    RatingsApiError,
    saveSettings,
    sendRating,
    setUsageCounts,
    setHidden,
    setLiked,
    setOnWatchList,
    setRating,
    setWatched,
    withdrawRating,
    type Identity,
    type RatingValue,
    type SendOptions,
    type Settings,
} from '../../store';
import { __resetForTests, closeDb } from '../../store/db';
import { __usageRecordForTests } from '../../store/usage';
import { OfflineError } from '../data';
import { faceOf } from '../rating/faces';
import { LoveIcon, ThumbsUpIcon } from '../results/icons';
import { ReportContext } from '../errors';
import { SHOW_FROM_LIST, SHOW_FROM_SIMILAR, showFromTonight } from '../router';
import type { Catalogue } from '../types';
import { ShowDetail } from './ShowDetail';

const data = vi.hoisted(() => ({ catalogue: null as unknown, error: null as Error | null }));
vi.mock('../data', async (orig) => {
    const availability = (await import('../../../../tests/Fixtures/app/availability.json')).default;
    return {
        ...(await orig<typeof import('../data')>()),
        loadCatalogue: vi.fn(async () => {
            if (data.error) throw data.error;
            return { data: data.catalogue, fromCache: false };
        }),
        loadAvailability: vi.fn(async () => {
            if (data.error) throw data.error;
            return { data: structuredClone(availability), fromCache: false };
        }),
    };
});

// The real store, with a way to make one save fail, and the ratings service and key stubbed.
const fakeIdentity = vi.hoisted(() => ({ publicKeyRaw: 'test-key' }));
vi.mock('../../store', async (orig) => {
    const store = await orig<typeof import('../../store')>();
    return {
        ...store,
        setWatched: vi.fn(store.setWatched),
        setLiked: vi.fn(store.setLiked),
        isLiked: vi.fn(store.isLiked),
        isOnWatchList: vi.fn(store.isOnWatchList),
        setOnWatchList: vi.fn(store.setOnWatchList),
        listWatched: vi.fn(store.listWatched),
        noteFeature: vi.fn(store.noteFeature),
        getIdentity: vi.fn(async () => fakeIdentity),
        getOrCreateIdentity: vi.fn(async () => fakeIdentity),
        sendRating: vi.fn(async () => 'saved' as const),
        withdrawRating: vi.fn(async () => 'withdrawn' as const),
    };
});

// Every service, so the fixture's shows all have one.
const base: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: 'all' };

beforeEach(async () => {
    closeDb();
    __resetForTests();
    data.catalogue = structuredClone(catalogueFixture);
    data.error = null;
    history.replaceState(null, '', '/show/90001');
    await saveSettings(base);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const open = async (id = 90001, report = vi.fn()) => {
    render(
        <ReportContext.Provider value={report}>
            <ShowDetail id={id} settings={base} />
        </ReportContext.Provider>,
    );
    return report;
};
const watchButton = () => screen.getByRole('button', { name: 'Mark as watched' });

it('shows the title, the card text and the LWTV score meter', async () => {
    await open();
    expect(await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' })).toBeTruthy();
    expect(screen.getByText('2019 · 3 seasons · Series')).toBeTruthy();
    // The same one trope the card shows.
    expect(screen.getByText('Period drama')).toBeTruthy();
    expect(screen.getByText('Max')).toBeTruthy();
    expect(screen.queryByText('Max · Gold star')).toBeNull();
    // The tier is the star beside the name, named for screen readers, not written out.
    expect(screen.getByRole('img', { name: 'Gold star' })).toBeTruthy();
    expect(screen.getByText('Low warning')).toBeTruthy();
    const meter = screen.getByRole('meter', { name: 'LWTV score out of 100' });
    expect(meter.getAttribute('aria-valuenow')).toBe('84');
});

it('shows N/A for an unscored show, and no warning line', async () => {
    await open(90004);
    await screen.findByRole('heading', { level: 1, name: 'Harbor Street' });
    const score = screen.getByRole('region', { name: 'LWTV score' });
    expect(within(score).getByText('N/A')).toBeTruthy();
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.queryByText('No warning listed')).toBeNull();
    expect(screen.queryByRole('img', { name: 'Gold star' })).toBeNull();
});

it('links to the show on LezWatch.TV, outside the app', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    const link = screen.getByRole('link', { name: 'Read more on LezWatch.TV (opens in your browser)' });
    expect(link.getAttribute('href')).toBe('https://lezwatchtv.com/show/the-lantern-years/');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    // The icon is decoration; the hidden text says it leaves the app.
    expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // Low on the screen: after Mark as watched, not in the header.
    expect(watchButton().compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('header')?.contains(link)).toBe(false);
});

it.each([
    ['another site', 'https://example.com/show/the-lantern-years/'],
    ['plain http', 'http://lezwatchtv.com/show/the-lantern-years/'],
    ['nothing', ''],
])('shows no LezWatch.TV link when the url is %s', async (_, url) => {
    (data.catalogue as Catalogue).shows.find((s) => s.id === 90001)!.url = url;
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    expect(screen.queryByRole('link', { name: /LezWatch\.TV/ })).toBeNull();
});

it('has a separate viewer score card that says there are not enough ratings yet', async () => {
    await open();
    const card = await screen.findByRole('region', { name: 'Viewer score' });
    expect(within(card).getByText('Not enough ratings yet')).toBeTruthy();
    expect(within(card).getByText('A score shows once more people have rated this show.')).toBeTruthy();
    // The popcorn icon is decoration only.
    expect(card.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // Not inside the LWTV score box.
    expect(screen.getByRole('region', { name: 'LWTV score' }).contains(card)).toBe(false);
});

it('never uses stars, hearts or a "controversial" flag for the viewer score', async () => {
    await open();
    const card = await screen.findByRole('region', { name: 'Viewer score' });
    expect(card.textContent).not.toMatch(/star|heart|[★☆♥♡]/i);
    expect(document.body.textContent).not.toMatch(/controversial/i);
});

it('marks a show as watched on the device, and unmarks it', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(screen.getByText('Mark this show as watched to rate it.')).toBeTruthy();

    await userEvent.click(watchButton());
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('true'));
    expect(await isWatched(90001)).toBe(true);
    expect(screen.queryByText('Mark this show as watched to rate it.')).toBeNull();

    await userEvent.click(watchButton());
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(await isWatched(90001)).toBe(false);
});

it('once watched, shows Rate this show, which opens the rate sheet', async () => {
    await open();
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(screen.queryByRole('button', { name: 'Rate this show' })).toBeNull();

    await userEvent.click(watchButton());
    await userEvent.click(await screen.findByRole('button', { name: 'Rate this show' }));

    const sheet = screen.getByRole('dialog', { name: 'Rate this show' });
    expect(document.activeElement).toBe(within(sheet).getByRole('heading', { name: 'Rate this show' }));
    expect(document.querySelector('main')?.hasAttribute('inert')).toBe(true);
    expect(within(sheet).getByText('The Lantern Years')).toBeTruthy();
    expect(within(sheet).getByText('Sent with an anonymous key. No name or email.')).toBeTruthy();
    for (const w of ['Hate', 'Dislike', 'Meh', 'Like', 'Love']) expect(within(sheet).getByRole('radio', { name: w })).toBeTruthy();
    expect(sheet.textContent).not.toMatch(/out of 5|· Low|· High/);
    expect(within(sheet).getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('main')?.hasAttribute('inert')).toBe(false);
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rate this show' })));
});

const rateAndSave = async (stars: RatingValue) => {
    await userEvent.click(await screen.findByRole('button', { name: /Rate this show|Change your rating/ }));
    const sheet = screen.getByRole('dialog');
    await userEvent.click(within(sheet).getByRole('radio', { name: faceOf(stars).word }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
};

it('saves a rating to the server and the device, then says what it is', async () => {
    await setWatched(90001, true);
    await open();

    await rateAndSave(4);

    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(vi.mocked(sendRating)).toHaveBeenCalledWith(fakeIdentity, 90001, 4, expect.anything());
    expect(await getRating(90001)).toBe(4);
    expect(screen.getByText('You rated The Lantern Years as Like')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change your rating' })).toBeTruthy();
});

it('opens on the rating already given, and re-rating replaces it', async () => {
    await setWatched(90001, true);
    await setRating(90001, 2);
    await open();

    await userEvent.click(await screen.findByRole('button', { name: 'Change your rating' }));
    expect((screen.getByRole('radio', { name: 'Dislike' }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'Love' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() => expect(screen.getByText('You rated The Lantern Years as Love')).toBeTruthy());
    expect(await getRating(90001)).toBe(5);
});

/** A sendRating that starts the first-rating check, then waits to be told how it ends. */
function checkingSend() {
    let finish!: (ok: boolean) => void;
    let options!: SendOptions;
    vi.mocked(sendRating).mockImplementationOnce(async (_i: Identity, _s: number, _v: number, o: SendOptions = {}) => {
        options = o;
        o.onCheck?.();
        const ok = await new Promise<boolean>((r) => (finish = r));
        if (!ok) throw new RatingsApiError('no', null, null, true);
        return 'saved' as const;
    });
    return { finish: (ok: boolean) => finish(ok), options: () => options };
}

it('runs the first-rating check, and on failure offers Retry that resends the same rating', async () => {
    await setWatched(90001, true);
    await open();
    const first = checkingSend();

    await rateAndSave(3);

    const sheet = await screen.findByRole('dialog', { name: 'First rating' });
    expect(within(sheet).getByRole('progressbar', { name: "Checking you're a real person" })).toBeTruthy();
    expect(within(sheet).getByText('This happens once, before your first rating is sent. No name or email.')).toBeTruthy();

    first.finish(false);
    expect(await within(sheet).findByRole('alert')).toBeTruthy();
    expect(within(sheet).getByText(/Your rating hasn't been sent/)).toBeTruthy();
    expect(await getRating(90001)).toBeNull();

    await userEvent.click(within(sheet).getByRole('button', { name: 'Retry' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(vi.mocked(sendRating)).toHaveBeenLastCalledWith(fakeIdentity, 90001, 3, expect.anything());
    expect(await getRating(90001)).toBe(3);
});

it('Cancel during the check stops the rating and keeps nothing', async () => {
    await setWatched(90001, true);
    await open();
    const first = checkingSend();

    await rateAndSave(3);
    const sheet = await screen.findByRole('dialog', { name: 'First rating' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(first.options().signal?.aborted).toBe(true);
    first.finish(true);
    expect(await getRating(90001)).toBeNull();
});

it('says so when a vote cannot reach the server, and keeps the sheet open', async () => {
    await setWatched(90001, true);
    const report = await open();
    vi.mocked(sendRating).mockRejectedValueOnce(new RatingsApiError('offline', null, null, true));

    await rateAndSave(4);

    const sheet = screen.getByRole('dialog', { name: 'Rate this show' });
    expect(await within(sheet).findByText(/couldn't reach LezWatch.TV/)).toBeTruthy();
    expect(await getRating(90001)).toBeNull();
    expect(report).not.toHaveBeenCalled();
});

it('un-marking a rated show takes the vote back off the server, then forgets it', async () => {
    await setWatched(90001, true);
    await setRating(90001, 4);
    await open();
    await screen.findByText('You rated The Lantern Years as Like');

    await userEvent.click(watchButton());

    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(vi.mocked(withdrawRating)).toHaveBeenCalledWith(fakeIdentity, 90001);
    expect(await getRating(90001)).toBeNull();
    expect(await isWatched(90001)).toBe(false);
});

it('un-marking an unrated show sends nothing', async () => {
    await setWatched(90001, true);
    await open();
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('true'));

    await userEvent.click(watchButton());

    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(vi.mocked(withdrawRating)).not.toHaveBeenCalled();
});

it('keeps the show watched and rated when the vote cannot be taken back', async () => {
    await setWatched(90001, true);
    await setRating(90001, 4);
    const report = await open();
    await screen.findByText('You rated The Lantern Years as Like');
    vi.mocked(withdrawRating).mockRejectedValueOnce(new RatingsApiError('offline', null, null, true));

    await userEvent.click(watchButton());

    expect(await screen.findByText(/couldn't take back your rating/)).toBeTruthy();
    expect(watchButton().getAttribute('aria-pressed')).toBe('true');
    expect(await getRating(90001)).toBe(4);
    expect(await isWatched(90001)).toBe(true);
    expect(report).not.toHaveBeenCalled();
});

it('turning Watched off in the sheet closes it and takes the rating back', async () => {
    await setWatched(90001, true);
    await setRating(90001, 4);
    await open();

    await userEvent.click(await screen.findByRole('button', { name: 'Change your rating' }));
    await userEvent.click(screen.getByRole('switch', { name: /Watched/ }));

    expect(screen.queryByRole('dialog')).toBeNull();
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(vi.mocked(withdrawRating)).toHaveBeenCalledWith(fakeIdentity, 90001);
    expect(await getRating(90001)).toBeNull();
});

it('starts pressed for a show already watched', async () => {
    await setWatched(90001, true);
    await open();
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('true'));
});

it('reports a failed save and keeps the button as it was', async () => {
    const report = await open();
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    vi.mocked(setWatched).mockRejectedValueOnce(new Error('disk full'));
    await userEvent.click(watchButton());
    await vi.waitFor(() => expect(report).toHaveBeenCalled());
    expect(watchButton().getAttribute('aria-pressed')).toBe('false');
});

it('a show not in the cached list gets a not-found state with a way back', async () => {
    await open(123456);
    expect(await screen.findByRole('heading', { level: 1, name: "We can't find that show" })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark as watched' })).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Back to your shows' }));
    expect(location.pathname).toBe('/shows');
});

it('offline with no saved list, it says so and offers the way back', async () => {
    data.error = new OfflineError();
    const report = await open();
    expect(await screen.findByText(/You're offline/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to your shows' })).toBeTruthy();
    expect(report).not.toHaveBeenCalled();
});

it('reports any other load failure', async () => {
    data.error = new Error('500');
    const report = await open();
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith(data.error));
});

it('Back goes back in history when the list opened the show', async () => {
    history.replaceState(SHOW_FROM_LIST, '', '/show/90001');
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const link = screen.getByRole('link', { name: 'Back to your shows' });
    expect(link.getAttribute('href')).toBe('/shows');
    await userEvent.click(link);
    expect(back).toHaveBeenCalledOnce();
});

it('Back says Back to search and goes back when search opened the show', async () => {
    history.replaceState({ from: 'search' }, '', '/show/90001');
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    expect(screen.queryByRole('link', { name: 'Back to your shows' })).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Back to search' }));
    expect(back).toHaveBeenCalledOnce();
});

it('leaves a modified click on Back to the browser', async () => {
    history.replaceState(SHOW_FROM_LIST, '', '/show/90001');
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const e = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true });
    screen.getByRole('link', { name: 'Back to your shows' }).dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(back).not.toHaveBeenCalled();
});

it.each([
    [{ name: 'tonight' } as const, 'Back to This week', '/'],
    [{ name: 'tonight-new' } as const, 'Back to Something new', '/tonight/new'],
    [{ name: 'tonight-rewatch' } as const, 'Back to A comfort rewatch', '/tonight/rewatch'],
])('opened from %o, Back is named for that screen, links to it and goes back', async (route, name, path) => {
    history.replaceState(showFromTonight(route), '', '/show/90001');
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    expect(screen.queryByRole('link', { name: 'Back to your shows' })).toBeNull();
    const link = screen.getByRole('link', { name });
    expect(link.getAttribute('href')).toBe(path);
    await userEvent.click(link);
    expect(back).toHaveBeenCalledOnce();
});

it('opened from Tonight, the not-found way back is named for Tonight', async () => {
    history.replaceState(showFromTonight({ name: 'tonight-new' }), '', '/show/123456');
    await open(123456);
    expect(await screen.findByRole('heading', { level: 1, name: "We can't find that show" })).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Back to Something new' });
    expect(link.textContent).toBe('Back to Something new');
    expect(link.getAttribute('href')).toBe('/tonight/new');
});

it('opened from Tonight while offline, the way back is named for Tonight', async () => {
    data.error = new OfflineError();
    history.replaceState(showFromTonight({ name: 'tonight' }), '', '/show/90001');
    await open();
    expect(await screen.findByText(/You're offline/)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Back to This week' });
    expect(link.textContent).toBe('Back to This week');
    expect(link.getAttribute('href')).toBe('/');
});

it('Back opens the list when the show was opened directly', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await userEvent.click(screen.getByRole('link', { name: 'Back to your shows' }));
    expect(location.pathname).toBe('/shows');
});

it('has the main nav, with Shows as the current screen', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Shows' }).getAttribute('aria-current')).toBe('page');
});

it('works with a catalogue that has no format for the show', async () => {
    const c = data.catalogue as Catalogue;
    c.shows[0] = { ...c.shows[0], formats: [], year_start: null };
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    expect(screen.getByText('Max')).toBeTruthy();
});

it('puts the on-air badge on the year line, and a skull by the name for a death', async () => {
    const c = data.catalogue as Catalogue;
    c.shows[0] = { ...c.shows[0], on_air: true, queer_death: true };
    await open();
    const title = await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    expect(screen.getByText('on-air').closest('p')?.textContent).toBe('2019 · 3 seasons · Series on-air');
    const skull = screen.getByRole('img', { name: 'A queer character dies' });
    expect(title.parentElement?.contains(skull)).toBe(true);
});

it('puts a named heart by the name for a Show We Love', async () => {
    await open();
    const title = await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    const heart = screen.getByRole('img', { name: 'A show we love' });
    expect(title.parentElement?.contains(heart)).toBe(true);
    // Beside the heading, so the heading's name stays the title.
    expect(title.contains(heart)).toBe(false);
});

it('shows no heart and no season count for a show without them', async () => {
    // Harbor Street: seasons unknown, not a Show We Love.
    await open(90004);
    await screen.findByRole('heading', { level: 1, name: 'Harbor Street' });
    expect(screen.queryByRole('img', { name: 'A show we love' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/season/);
});

it('reads a catalogue without we_love and seasons as not loved and unknown', async () => {
    const { withShowDefaults } = await import('../data');
    const c = data.catalogue as Catalogue;
    for (const s of c.shows) {
        delete (s as Partial<typeof s>).we_love;
        delete (s as Partial<typeof s>).seasons;
    }
    data.catalogue = withShowDefaults(c);
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    expect(screen.getByText('2019 · Series')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'A show we love' })).toBeNull();
});

it('has no emoji', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
});

it('puts the green check beside the name once watched, and takes it off when unmarked', async () => {
    await open();
    const title = await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    expect(screen.queryByRole('img', { name: /^Watched/ })).toBeNull();

    await userEvent.click(watchButton());
    const check = await screen.findByRole('img', { name: 'Watched' });
    expect(title.parentElement?.contains(check)).toBe(true);
    // Beside the heading, so the heading's name stays the title.
    expect(title.contains(check)).toBe(false);

    await userEvent.click(watchButton());
    await vi.waitFor(() => expect(screen.queryByRole('img', { name: /^Watched/ })).toBeNull());
});

it('names the check "Watched and rated" for a rated show', async () => {
    await setWatched(90001, true);
    await setRating(90001, 3);
    await open();
    expect(await screen.findByRole('img', { name: 'Watched and rated' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Watched' })).toBeNull();
});

/** The feature flags the usage counts have noted, across this week and last. */
async function usedFlags(): Promise<string[]> {
    const state = await __usageRecordForTests();
    return Object.values(state?.used ?? {}).flat();
}

it('with usage counts on, notes that a show page was opened, a show marked watched and one rated, never which', async () => {
    await setUsageCounts(true);
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await vi.waitFor(async () => expect(await usedFlags()).toEqual(['show']));

    await vi.waitFor(() => expect(watchButton().getAttribute('aria-pressed')).toBe('false'));
    await userEvent.click(watchButton());
    await vi.waitFor(async () => expect(await usedFlags()).toEqual(['show', 'watched']));

    await rateAndSave(4);
    await vi.waitFor(async () => expect(await usedFlags()).toEqual(['show', 'watched', 'rated']));
    const state = await __usageRecordForTests();
    expect(JSON.stringify(state)).not.toMatch(/90001|Lantern|"4"|:4\b/);
});

it('with usage counts off, notes nothing', async () => {
    await setWatched(90001, true);
    await open();
    await rateAndSave(4);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await __usageRecordForTests()).toBeUndefined();
});

const likedButton = () => screen.getByRole('button', { name: 'Liked it' });
const notForMeButton = () => screen.getByRole('button', { name: 'Not for me' });
const HIDDEN_LINE = "You won't see this in suggestions or the show list.";
/** Waits until the device has answered and the button can be pressed. */
const ready = () => vi.waitFor(() => expect(likedButton().hasAttribute('disabled')).toBe(false));
const pressed = (button: () => HTMLElement, value: boolean) =>
    vi.waitFor(() => expect(button().getAttribute('aria-pressed')).toBe(String(value)));

it('Liked it is a toggle button with aria-pressed, shown while the show is unrated', async () => {
    await setWatched(90001, true);
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await ready();
    expect(likedButton().getAttribute('aria-pressed')).toBe('false');

    await userEvent.click(likedButton());
    await pressed(likedButton, true);
    expect(await isLiked(90001)).toBe(true);

    await userEvent.click(likedButton());
    await pressed(likedButton, false);
    expect(await isLiked(90001)).toBe(false);
    expect(await isWatched(90001)).toBe(true);
});

it('Liked it shows a thumbs-up, never the heart that means a Show We Love', async () => {
    await setWatched(90001, true);
    await open();
    await ready();
    const own = (icon: ReactElement) =>
        render(icon, { container: document.createElement('div') }).container.querySelector('svg')!.innerHTML;
    const icon = likedButton().querySelector('svg:last-of-type')!;
    expect(icon.innerHTML).toBe(own(<ThumbsUpIcon />));
    expect(icon.innerHTML).not.toBe(own(<LoveIcon />));
    expect(icon.getAttribute('aria-hidden')).toBe('true');
});

it('Liked it on an unwatched show marks it watched and liked, and does not call noteFeature', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await ready();
    vi.mocked(noteFeature).mockClear();

    await userEvent.click(likedButton());

    await pressed(likedButton, true);
    expect(watchButton().getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Rate this show' })).toBeTruthy();
    expect(await isWatched(90001)).toBe(true);
    expect(await isLiked(90001)).toBe(true);
    expect(vi.mocked(noteFeature)).not.toHaveBeenCalled();
});

it('after rating, Liked it is gone', async () => {
    await setLiked(90001, true);
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await pressed(likedButton, true);

    await rateAndSave(4);

    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Liked it' })).toBeNull());
    expect(await isLiked(90001)).toBe(false);

    // Un-watching takes the rating back, and the button returns unpressed.
    await userEvent.click(watchButton());
    await pressed(likedButton, false);
});

it('Not for me toggles and shows its line with an Undo button', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await ready();
    expect(notForMeButton().getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText(HIDDEN_LINE)).toBeNull();

    await userEvent.click(notForMeButton());
    await pressed(notForMeButton, true);
    expect(screen.getByText(HIDDEN_LINE)).toBeTruthy();
    expect(await isHidden(90001)).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await pressed(notForMeButton, false);
    expect(screen.queryByText(HIDDEN_LINE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(await isHidden(90001)).toBe(false);
    // Undo goes away with the line, so focus moves to the toggle it belongs to.
    expect(document.activeElement).toBe(notForMeButton());

    // The button itself turns it back off too.
    await userEvent.click(notForMeButton());
    await pressed(notForMeButton, true);
    await userEvent.click(notForMeButton());
    await pressed(notForMeButton, false);
    expect(await isHidden(90001)).toBe(false);
});

it('Not for me on a liked show clears Liked it', async () => {
    await setLiked(90001, true);
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await pressed(likedButton, true);

    await userEvent.click(notForMeButton());

    await pressed(likedButton, false);
    expect(await isLiked(90001)).toBe(false);
    expect(watchButton().getAttribute('aria-pressed')).toBe('true');

    // And Liked it clears Not for me.
    await userEvent.click(likedButton());
    await pressed(notForMeButton, false);
    expect(screen.queryByText(HIDDEN_LINE)).toBeNull();
    expect(await isHidden(90001)).toBe(false);
});

it('two quick clicks on Liked it change the state once', async () => {
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await ready();
    vi.mocked(setLiked).mockClear();

    fireEvent.click(likedButton());
    fireEvent.click(likedButton());

    await pressed(likedButton, true);
    expect(vi.mocked(setLiked)).toHaveBeenCalledOnce();
    expect(await isLiked(90001)).toBe(true);
});

it('un-marking watched on a liked, unrated show drops Liked and makes no ratings request', async () => {
    await setLiked(90001, true);
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await pressed(likedButton, true);
    const fetched = vi.spyOn(globalThis, 'fetch');
    vi.mocked(withdrawRating).mockClear();

    await userEvent.click(watchButton());

    await pressed(likedButton, false);
    expect(await isLiked(90001)).toBe(false);
    expect(fetched.mock.calls.filter(([url]) => String(url).includes('/api/ratings'))).toEqual([]);
    expect(vi.mocked(withdrawRating)).not.toHaveBeenCalled();
});

it('a hidden show opened at /show/:id renders its page with the Undo line', async () => {
    await setHidden(90001, true);
    await open();
    expect(await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' })).toBeTruthy();
    expect(await screen.findByText(HIDDEN_LINE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    expect(notForMeButton().getAttribute('aria-pressed')).toBe('true');
});

it('neither button shows until the device answers', async () => {
    await setHidden(90001, true);
    // Hold the answer back, so the unanswered page can be looked at.
    vi.mocked(isLiked).mockImplementationOnce(() => new Promise<boolean>(() => {}));
    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    expect(screen.queryByRole('button', { name: 'Liked it' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Not for me' })).toBeNull();
    expect(screen.queryByText(HIDDEN_LINE)).toBeNull();
});

it('opening an already-rated show never renders Liked it', async () => {
    await setWatched(90001, true);
    await setRating(90001, 4);
    let answer!: (liked: boolean) => void;
    vi.mocked(isLiked).mockImplementationOnce(() => new Promise<boolean>((resolve) => (answer = resolve)));
    let seen = false;
    const watcher = new MutationObserver(() => {
        seen ||= screen.queryByRole('button', { name: 'Liked it' }) !== null;
    });
    watcher.observe(document.body, { childList: true, subtree: true });

    await open();
    await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
    await act(async () => answer(false));
    await screen.findByRole('button', { name: 'Change your rating' });
    watcher.disconnect();

    expect(notForMeButton()).toBeTruthy();
    expect(seen).toBe(false);
});

describe('More like this', () => {
    const section = () => screen.findByRole('region', { name: 'More like this' });
    const diamond = async () => within(await section()).getByRole('link', { name: /Diamond Girls/ });
    let scrollTo: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    });

    it('comes after the actions and before the LezWatch.TV link, picked shows first', async () => {
        await open();
        const region = await section();
        expect(within(region).getAllByRole('link')[0].textContent).toContain('Diamond Girls');
        const more = screen.getByRole('link', { name: 'Read more on LezWatch.TV (opens in your browser)' });
        expect(region.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(likedButton().compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('draws nothing until the device has been read', async () => {
        vi.mocked(listWatched).mockImplementationOnce(() => new Promise(() => {}));
        await open();
        await screen.findByRole('heading', { name: 'The Lantern Years', level: 1 });
        expect(screen.queryByRole('region', { name: 'More like this' })).toBeNull();
    });

    it('opening a suggestion saves this page\'s place and opens the show', async () => {
        history.replaceState(SHOW_FROM_LIST, '', '/show/90001');
        await open();
        const link = await diamond();
        const replace = vi.spyOn(history, 'replaceState');
        fireEvent.click(link);
        expect(replace).toHaveBeenCalledWith({ ...SHOW_FROM_LIST, similar: { scrollY: window.scrollY, showId: 90002 } }, '', '/show/90001');
        expect(location.pathname).toBe('/show/90002');
        expect(history.state).toEqual({ ...SHOW_FROM_SIMILAR, title: 'The Lantern Years' });
    });

    it('opens a suggested show at the top, with a back link named for the show it came from', async () => {
        history.replaceState({ ...SHOW_FROM_SIMILAR, title: 'Diamond Girls' }, '', '/show/90001');
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        await open();
        expect(scrollTo).toHaveBeenCalledWith(0, 0);
        await userEvent.click(screen.getByRole('link', { name: 'Back to Diamond Girls' }));
        expect(back).toHaveBeenCalled();
    });

    it('coming back restores the place and focuses the row it opened', async () => {
        history.replaceState({ ...SHOW_FROM_LIST, similar: { scrollY: 640, showId: 90002 } }, '', '/show/90001');
        await open();
        const link = await diamond();
        await vi.waitFor(() => expect(document.activeElement).toBe(link));
        expect(scrollTo).toHaveBeenCalledWith(0, 640);
        expect(history.state).toEqual(SHOW_FROM_LIST);
    });

    it('coming back with that row gone restores the place and focuses the heading', async () => {
        await setHidden(90002, true);
        history.replaceState({ ...SHOW_FROM_LIST, similar: { scrollY: 640, showId: 90002 } }, '', '/show/90001');
        await open();
        const region = await section();
        await vi.waitFor(() => expect(document.activeElement).toBe(within(region).getByRole('heading', { name: 'More like this' })));
        expect(scrollTo).toHaveBeenCalledWith(0, 640);
    });

    it("waits for the page's own buttons before restoring, so they can't push the row down after", async () => {
        let answer!: (v: boolean) => void;
        vi.mocked(isLiked).mockImplementationOnce(() => new Promise((r) => (answer = r)));
        history.replaceState({ ...SHOW_FROM_LIST, similar: { scrollY: 640, showId: 90002 } }, '', '/show/90001');
        await open();
        await diamond();
        expect(scrollTo).not.toHaveBeenCalledWith(0, 640);
        await act(async () => answer(false));
        expect(scrollTo).toHaveBeenCalledWith(0, 640);
        expect(document.activeElement).toBe(await diamond());
    });

    it('restores anyway when the page\'s own marks fail to read', async () => {
        vi.mocked(isLiked).mockImplementationOnce(async () => {
            throw new Error('read failed');
        });
        history.replaceState({ ...SHOW_FROM_LIST, similar: { scrollY: 640, showId: 90002 } }, '', '/show/90001');
        const report = await open();
        await diamond();
        await vi.waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 640));
        expect(report).toHaveBeenCalled();
    });

    it('the middle page of a chain restores its place rather than jumping to the top', async () => {
        history.replaceState({ ...SHOW_FROM_SIMILAR, title: 'X', similar: { scrollY: 300, showId: 90002 } }, '', '/show/90001');
        await open();
        await diamond();
        await vi.waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 300));
        expect(scrollTo).not.toHaveBeenCalledWith(0, 0);
    });
});

describe('watch list', () => {
    const listButton = () => screen.getByRole('button', { name: /^(Add to watch list|On your watch list)$/ });
    const HELP = 'Your watch list shows come first on This week.';
    const shown = async () => {
        await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
        return vi.waitFor(() => listButton());
    };

    it('the watch list button toggles', async () => {
        await open();
        await shown();
        expect(listButton().textContent).toBe('Add to watch list');
        expect(listButton().getAttribute('aria-pressed')).toBe('false');

        await userEvent.click(listButton());
        await pressed(listButton, true);
        expect(listButton().textContent).toBe('On your watch list');
        expect(await isOnWatchList(90001)).toBe(true);

        await userEvent.click(listButton());
        await pressed(listButton, false);
        expect(listButton().textContent).toBe('Add to watch list');
        expect(await isOnWatchList(90001)).toBe(false);
    });

    it('starts pressed for a show already on the watch list', async () => {
        await setOnWatchList(90001, true);
        await open();
        await shown();
        expect(listButton().getAttribute('aria-pressed')).toBe('true');
        expect(listButton().textContent).toBe('On your watch list');
    });

    it('sits above Mark as watched, apart from Liked and Not for me', async () => {
        await open();
        await shown();
        await ready();
        // DOCUMENT_POSITION_FOLLOWING: the second node comes after the first.
        expect(listButton().compareDocumentPosition(watchButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(listButton().closest('.lw-app-show__prefs')).toBeNull();
    });

    it('shows a bookmark when off and a check when on', async () => {
        await open();
        await shown();
        expect(listButton().querySelector('[data-icon="bookmark"]')).not.toBeNull();
        expect(listButton().querySelector('[data-icon="check"]')).toBeNull();
        await userEvent.click(listButton());
        await pressed(listButton, true);
        expect(listButton().querySelector('[data-icon="check"]')).not.toBeNull();
        expect(listButton().querySelector('[data-icon="bookmark"]')).toBeNull();
    });

    it('the help line shows', async () => {
        await open();
        await shown();
        expect(screen.getByText(HELP)).toBeTruthy();
    });

    it('Not for me turns the watch list off on screen', async () => {
        await setOnWatchList(90001, true);
        await open();
        await shown();
        await ready();
        await pressed(listButton, true);

        await userEvent.click(notForMeButton());

        await pressed(notForMeButton, true);
        await pressed(listButton, false);
        expect(await isOnWatchList(90001)).toBe(false);
    });

    it('adding to the watch list clears Not for me on screen', async () => {
        await setHidden(90001, true);
        await open();
        await shown();
        await pressed(notForMeButton, true);

        await userEvent.click(listButton());

        await pressed(listButton, true);
        await pressed(notForMeButton, false);
        expect(screen.queryByText(HIDDEN_LINE)).toBeNull();
        expect(await isHidden(90001)).toBe(false);
    });

    it('leaves Watched, Liked and the rating alone', async () => {
        await setLiked(90001, true);
        await open();
        await shown();
        await pressed(likedButton, true);

        await userEvent.click(listButton());
        await pressed(listButton, true);

        expect(likedButton().getAttribute('aria-pressed')).toBe('true');
        expect(watchButton().getAttribute('aria-pressed')).toBe('true');
        expect(await isLiked(90001)).toBe(true);
        expect(await getRating(90001)).toBeNull();
    });

    it('the button waits for the device', async () => {
        await setOnWatchList(90001, true);
        let answer!: (on: boolean) => void;
        vi.mocked(isOnWatchList).mockImplementationOnce(() => new Promise<boolean>((resolve) => (answer = resolve)));
        let sawOff = false;
        const watcher = new MutationObserver(() => {
            sawOff ||= screen.queryByRole('button', { name: 'Add to watch list' }) !== null;
        });
        watcher.observe(document.body, { childList: true, subtree: true });

        await open();
        await screen.findByRole('heading', { level: 1, name: 'The Lantern Years' });
        expect(screen.queryByRole('button', { name: /watch list/ })).toBeNull();
        expect(screen.queryByText(HELP)).toBeNull();

        await act(async () => answer(true));
        await pressed(listButton, true);
        watcher.disconnect();
        expect(sawOff).toBe(false);
    });

    it('a write error shows the Not changed alert and keeps the button as it was', async () => {
        const report = await open();
        await shown();
        vi.mocked(setOnWatchList).mockRejectedValueOnce(new Error('disk full'));

        await userEvent.click(listButton());

        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toContain('Not changed:');
        expect(alert.textContent).toContain("We couldn't change your watch list");
        expect(listButton().getAttribute('aria-pressed')).toBe('false');
        expect(report).not.toHaveBeenCalled();

        // The next try clears it.
        await userEvent.click(listButton());
        await pressed(listButton, true);
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('two quick clicks change it once', async () => {
        await open();
        await shown();
        vi.mocked(setOnWatchList).mockClear();

        fireEvent.click(listButton());
        fireEvent.click(listButton());

        await pressed(listButton, true);
        expect(vi.mocked(setOnWatchList)).toHaveBeenCalledOnce();
    });
});

describe('opened from a Rate it link', () => {
    const rateIt = () => history.replaceState({ ...showFromTonight({ name: 'tonight' }), rate: true }, '', '/show/90001');

    it('focuses Rate this show when the show is watched, and drops the flag from the entry', async () => {
        await setWatched(90001, true);
        await setLiked(90001, true);
        rateIt();
        await open();
        const rate = await screen.findByRole('button', { name: 'Rate this show' });
        await vi.waitFor(() => expect(document.activeElement).toBe(rate));
        expect(history.state).toEqual(showFromTonight({ name: 'tonight' }));
    });

    it('focuses Mark as watched when the show is no longer watched (un-watched since), since rating comes after it', async () => {
        // Liking marks a show watched, so this is a show un-marked between the tap and the page.
        rateIt();
        await open();
        await vi.waitFor(() => expect(document.activeElement).toBe(watchButton()));
        expect(screen.getByText('Mark this show as watched to rate it.')).toBeTruthy();
    });

    it('moves no focus when opened the usual way from This week', async () => {
        await setWatched(90001, true);
        history.replaceState(showFromTonight({ name: 'tonight' }), '', '/show/90001');
        await open();
        await screen.findByRole('button', { name: 'Rate this show' });
        expect(document.activeElement).toBe(document.body);
    });
});
