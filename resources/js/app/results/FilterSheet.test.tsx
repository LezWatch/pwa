// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, type Settings } from '../../store';
import type { Availability, Catalogue } from '../types';
import { filterShows } from './filter';
import { FilterSheet, type FilterSheetProps, type SheetPage } from './FilterSheet';
import { NO_MARKS, type Marks } from './marks';

afterEach(cleanup);

const catalogue = catalogueFixture as unknown as Catalogue;
const availability = availabilityFixture as unknown as Availability;
const base: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: ['netflix'] };

type Props = Omit<FilterSheetProps, 'page' | 'onPage' | 'onBack'> & {
    onPage?: FilterSheetProps['onPage'];
    onBack?: FilterSheetProps['onBack'];
};

/** Holds the page the way Home does, without the history entries. */
function Sheet({ onPage, onBack, ...props }: Props) {
    const [page, setPage] = useState<SheetPage>('main');
    return (
        <FilterSheet
            {...props}
            page={page}
            onPage={(p) => {
                onPage?.(p);
                setPage(p);
            }}
            onBack={() => {
                onBack?.();
                setPage('main');
            }}
        />
    );
}

function setup(
    settings: Settings = base,
    onApply: (d: Settings) => Promise<void> = async () => {},
    marks: Marks = NO_MARKS,
    data: Catalogue = catalogue,
) {
    const apply = vi.fn(onApply);
    const close = vi.fn();
    const page = vi.fn();
    const back = vi.fn();
    render(
        <Sheet
            catalogue={data}
            availability={availability}
            settings={settings}
            marks={marks}
            onApply={apply}
            onClose={close}
            onPage={page}
            onBack={back}
        />,
    );
    return { apply, close, page, back };
}
const applyBtn = () => screen.getByRole('button', { name: /^Show \d+ Shows?$/ }) as HTMLButtonElement;
const genresBtn = () => screen.getByRole('button', { name: /^Genres, / });
const tropesBtn = () => screen.getByRole('button', { name: /^Tropes, / });
const backBtn = () => screen.getByRole('button', { name: 'Filters' });
const radio = (name: string) => screen.getByRole('radio', { name }) as HTMLInputElement;

it('counts live in the apply label', async () => {
    setup();
    expect(applyBtn().textContent).toBe('Show 2 Shows');
    await userEvent.click(screen.getByRole('switch', { name: /queer character dies/ }));
    expect(applyBtn().textContent).toBe('Show 3 Shows');
});

it('disables the tier chips while only-starred is off, and enables them when on', async () => {
    setup();
    const gold = screen.getByRole('button', { name: /Gold/ });
    expect(gold.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(gold);
    expect(gold.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(screen.getByRole('switch', { name: 'Only show starred shows' }));
    expect(gold.getAttribute('aria-disabled')).toBeNull();
    await userEvent.click(gold);
    expect(gold.getAttribute('aria-pressed')).toBe('false');
});

it('disables apply with a hint when no tier is picked', async () => {
    setup({ ...base, starsOnly: true, starTiers: ['gold'] });
    await userEvent.click(screen.getByRole('button', { name: /Gold/ }));
    expect(applyBtn().disabled).toBe(true);
    expect(screen.getByText('Pick at least one star, or turn this off.')).toBeTruthy();
});

it('resets to defaults but keeps region and services, calling neither callback', async () => {
    const { apply, close } = setup({
        ...base,
        hideQueerDeath: false,
        triggers: 'hide-any',
        tropes: { 101: 'include' },
        genres: { 301: 'exclude' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(applyBtn().textContent).toBe('Show 2 Shows');
    expect((screen.getByRole('radio', { name: 'Show all warnings' }) as HTMLInputElement).checked).toBe(true);
    expect(tropesBtn().getAttribute('aria-label')).toBe('Tropes, Any');
    expect(genresBtn().getAttribute('aria-label')).toBe('Genres, Any');
    expect(apply).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
});

it('changes the trigger setting and its help text', async () => {
    setup();
    await userEvent.click(screen.getByRole('radio', { name: 'Hide High warnings' }));
    expect(screen.getByText(/Hiding shows with High warnings/)).toBeTruthy();
});

it('closes on Escape and on the close button without applying', async () => {
    const { apply, close } = setup();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Close filters' }));
    expect(close).toHaveBeenCalledTimes(2);
    expect(apply).not.toHaveBeenCalled();
});

it('applies once with the draft, even on a double click', async () => {
    let release: () => void = () => {};
    const { apply } = setup(base, () => new Promise<void>((r) => (release = r)));
    await userEvent.dblClick(applyBtn());
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(base);
    release();
});

it('drops trope ids the catalogue no longer has when it applies, as setup does', async () => {
    const { apply } = setup({ ...base, tropes: { 101: 'include', 99999: 'exclude' } });
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledWith({ ...base, tropes: { 101: 'include' } });
});

it('drops genre ids the catalogue no longer has when it applies', async () => {
    const { apply } = setup({ ...base, genres: { 301: 'include', 99999: 'exclude' } });
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledWith({ ...base, genres: { 301: 'include' } });
});

it('saves the Black-star switch off when the catalogue has no Black-star shows', async () => {
    const none = { ...catalogue, shows: catalogue.shows.filter((s) => s.star !== 'anti') };
    const apply = vi.fn(async () => {});
    render(
        <Sheet catalogue={none} availability={availability} marks={NO_MARKS} settings={{ ...base, showAnti: true }} onApply={apply} onClose={() => {}} />,
    );
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledWith({ ...base, showAnti: false });
});

it('keeps the Black-star switch on when the catalogue has Black-star shows', async () => {
    const { apply } = setup({ ...base, showAnti: true });
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledWith({ ...base, showAnti: true });
});

it('lets the person try again when apply rejects', async () => {
    const { apply } = setup(base, async () => {
        throw new Error('nope');
    });
    await userEvent.click(applyBtn());
    await userEvent.click(applyBtn());
    expect(apply).toHaveBeenCalledTimes(2);
});

it('describes the Black-star switch only when none exist', () => {
    setup();
    // The fixture has an anti show, so no description.
    expect(screen.queryByText('None right now')).toBeNull();
    cleanup();
    const none = { ...catalogue, shows: catalogue.shows.filter((s) => s.star !== 'anti') };
    render(<Sheet catalogue={none} availability={availability} marks={NO_MARKS} settings={base} onApply={async () => {}} onClose={() => {}} />);
    expect(screen.getByText('None right now')).toBeTruthy();
});

it('focuses the heading and wraps Tab inside the panel', async () => {
    setup();
    const heading = screen.getByRole('heading', { name: 'Filters' });
    expect(document.activeElement).toBe(heading);
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(heading);
});

it('wraps Tab from the last control to the first', async () => {
    setup();
    const dialog = screen.getByRole('dialog');
    applyBtn().focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reset' }));
    expect(dialog.contains(document.activeElement)).toBe(true);
});

it('wraps Shift+Tab from the first control to the last', async () => {
    setup();
    const dialog = screen.getByRole('dialog');
    screen.getByRole('button', { name: 'Reset' }).focus();
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(applyBtn());
    expect(dialog.contains(document.activeElement)).toBe(true);
});

const panelEl = () => screen.getByRole('heading', { name: 'Filters' }).closest<HTMLElement>('.lw-app-sheet__panel')!;
const grip = () => panelEl().querySelector<HTMLElement>('.lw-app-filters__grip')!;
const drag = (from: number, to: number, end: 'pointerUp' | 'pointerCancel' = 'pointerUp') => {
    fireEvent.pointerDown(grip(), { pointerId: 1, clientY: from, isPrimary: true });
    fireEvent.pointerMove(grip(), { pointerId: 1, clientY: to });
    fireEvent[end](grip(), { pointerId: 1, clientY: to });
};

it('shows a drag handle at the top, hidden from screen readers and out of the tab order', () => {
    setup();
    const top = panelEl().firstElementChild!;
    expect(top).toBe(grip());
    expect(top.getAttribute('aria-hidden')).toBe('true');
    expect(top.querySelector('.lw-app-filters__handle')).not.toBeNull();
    expect(top.matches('button, [tabindex]')).toBe(false);
    expect(top.querySelector('button, input, [tabindex]')).toBeNull();
});

it('closes without applying when the handle is dragged down far enough', () => {
    const { apply, close } = setup();
    drag(100, 220);
    expect(close).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
});

it('follows the finger down, then snaps back on a short drag', () => {
    const { close } = setup();
    fireEvent.pointerDown(grip(), { pointerId: 1, clientY: 100, isPrimary: true });
    fireEvent.pointerMove(grip(), { pointerId: 1, clientY: 130 });
    expect(panelEl().style.transform).toBe('translateY(30px)');
    fireEvent.pointerUp(grip(), { pointerId: 1, clientY: 130 });
    expect(close).not.toHaveBeenCalled();
    expect(panelEl().style.transform).toBe('');
});

it('never moves the panel up, and an upward drag does not close', () => {
    const { close } = setup();
    fireEvent.pointerDown(grip(), { pointerId: 1, clientY: 300, isPrimary: true });
    fireEvent.pointerMove(grip(), { pointerId: 1, clientY: 100 });
    expect(panelEl().style.transform).toBe('translateY(0px)');
    fireEvent.pointerUp(grip(), { pointerId: 1, clientY: 100 });
    expect(close).not.toHaveBeenCalled();
});

it('does not close when the drag is cancelled', () => {
    const { close } = setup();
    drag(100, 300, 'pointerCancel');
    expect(close).not.toHaveBeenCalled();
    expect(panelEl().style.transform).toBe('');
});

it('ignores moves that did not start on the handle', () => {
    const { close } = setup();
    fireEvent.pointerMove(grip(), { pointerId: 1, clientY: 400 });
    fireEvent.pointerUp(grip(), { pointerId: 1, clientY: 400 });
    expect(close).not.toHaveBeenCalled();
    expect(panelEl().style.transform).toBe('');
});

it('shows a check on a pressed tier chip, not on an unpressed one', async () => {
    setup({ ...base, starsOnly: true, starTiers: ['gold'] });
    const gold = screen.getByRole('button', { name: /Gold/ });
    const silver = screen.getByRole('button', { name: /Silver/ });
    expect(gold.textContent).toContain('✓');
    expect(silver.textContent).not.toContain('✓');
    await userEvent.click(silver);
    expect(silver.textContent).toContain('✓');
});

it('groups the Stars controls under their heading', () => {
    setup();
    const stars = screen.getByRole('group', { name: 'Stars' });
    expect(within(stars).getByRole('switch', { name: 'Only show starred shows' })).toBeTruthy();
    expect(within(stars).getByRole('button', { name: /Gold/ })).toBeTruthy();
});

describe('list order', () => {
    const labels = ['Best match', 'Best match, on air first', 'Newest show first', 'Oldest show first', 'Recently added first'];
    const orderLabels = () =>
        within(screen.getByRole('group', { name: 'List order' }))
            .getAllByRole('radio')
            .map((r) => r.getAttribute('aria-label') ?? r.closest('label')!.textContent);
    /** A catalogue where no show has an added date, like one cached before 0.6.0. */
    const undated: Catalogue = { ...catalogue, shows: catalogue.shows.map((s) => ({ ...s, added: null })) };

    it('lists the five orders under List order, with on air first picked by default', () => {
        setup();
        expect(orderLabels()).toEqual(labels);
        expect(radio('Best match, on air first').checked).toBe(true);
    });

    it.each([
        ['Best match', 'best'],
        ['Newest show first', 'newest'],
        ['Oldest show first', 'oldest'],
        ['Recently added first', 'recent'],
    ] as const)('applies %s', async (label, sort) => {
        const { apply } = setup();
        await userEvent.click(radio(label));
        expect(radio(label).checked).toBe(true);
        await userEvent.click(applyBtn());
        expect(apply).toHaveBeenCalledWith(expect.objectContaining({ sort }));
    });

    it('says shows with no year come last only for the year orders', async () => {
        setup();
        expect(screen.queryByText('Shows with no year come last.')).toBeNull();
        await userEvent.click(radio('Newest show first'));
        expect(screen.getByText('Shows with no year come last.')).toBeTruthy();
        await userEvent.click(radio('Oldest show first'));
        expect(screen.getByText('Shows with no year come last.')).toBeTruthy();
        await userEvent.click(radio('Best match'));
        expect(screen.queryByText('Shows with no year come last.')).toBeNull();
    });

    it('says shows with no date added come last only for recently added', async () => {
        setup();
        expect(screen.queryByText('Shows with no date added come last.')).toBeNull();
        await userEvent.click(radio('Recently added first'));
        expect(screen.getByText('Shows with no date added come last.')).toBeTruthy();
        expect(screen.queryByText('Shows with no year come last.')).toBeNull();
        await userEvent.click(radio('Best match'));
        expect(screen.queryByText('Shows with no date added come last.')).toBeNull();
    });

    it('leaves out recently added while no show has a date', () => {
        setup(base, undefined, undefined, undated);
        expect(orderLabels()).toEqual(labels.filter((l) => l !== 'Recently added first'));
        expect(screen.queryByRole('radio', { name: 'Recently added first' })).toBeNull();
    });

    it('opens a saved recently added on the default order while it is hidden, and applies that', async () => {
        const { apply } = setup({ ...base, sort: 'recent' }, undefined, undefined, undated);
        expect(radio('Best match, on air first').checked).toBe(true);
        expect(screen.queryByText('Shows with no date added come last.')).toBeNull();
        await userEvent.click(applyBtn());
        expect(apply).toHaveBeenCalledWith(expect.objectContaining({ sort: defaultSettings().sort }));
    });

    it('opens a saved recently added as picked once the catalogue has dates', () => {
        setup({ ...base, sort: 'recent' });
        expect(radio('Recently added first').checked).toBe(true);
    });

    it('Reset puts it back to on air first', async () => {
        setup({ ...base, sort: 'oldest' });
        expect(radio('Oldest show first').checked).toBe(true);
        await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
        expect(radio('Best match, on air first').checked).toBe(true);
    });
});

describe('hide switches', () => {
    const names = ["Hide shows I've watched", /^Hide shows I rated Meh or lower/, /queer character dies/];

    it('groups the three under Hide: watched, rated Meh or lower, then death', () => {
        setup();
        const hide = screen.getByRole('group', { name: 'Hide' });
        const switches = within(hide).getAllByRole('switch');
        expect(switches).toHaveLength(3);
        names.forEach((n, i) => expect(switches[i]).toBe(within(hide).getByRole('switch', { name: n })));
        expect(switches.map((s) => s.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
        expect(within(switches[1]).getByText('Hate, Dislike or Meh')).toBeTruthy();
    });

    it('applies both new switches on', async () => {
        const { apply } = setup();
        await userEvent.click(screen.getByRole('switch', { name: names[0] }));
        await userEvent.click(screen.getByRole('switch', { name: names[1] }));
        await userEvent.click(applyBtn());
        expect(apply).toHaveBeenCalledWith(expect.objectContaining({ hideWatched: true, hideLowRated: true }));
    });

    it("counts with this device's lists, so hiding watched shows lowers the count", async () => {
        const all = filterShows(catalogue, availability, base);
        const watched = all.slice(0, 2).map((r) => r.show.id);
        const marks: Marks = { ...NO_MARKS, watched: new Set(watched), rated: new Set(), lowRated: new Set(), ratings: new Map() };
        setup(base, undefined, marks);
        expect(applyBtn().textContent).toBe(`Show ${all.length} Shows`);
        await userEvent.click(screen.getByRole('switch', { name: names[0] }));
        expect(applyBtn().textContent).toBe(`Show ${all.length - 2} Shows`);
    });
});

describe('main page', () => {
    it('puts large Genres and Tropes buttons first, then the switches, with no trope chips', () => {
        setup();
        const body = screen.getByRole('dialog').querySelector('.lw-app-filters__body')!;
        const order = [
            genresBtn(),
            tropesBtn(),
            screen.getByRole('group', { name: 'List order' }),
            screen.getByRole('group', { name: 'Hide' }),
            screen.getByRole('group', { name: 'Trigger warnings' }),
            screen.getByRole('group', { name: 'Stars' }),
        ];
        for (const el of order) expect(body.contains(el)).toBe(true);
        for (let i = 1; i < order.length; i++) {
            expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        }
        expect(genresBtn().className).toBe('lw-app-pagebtn');
        expect(genresBtn().querySelector('svg')).not.toBeNull();
        // The old chip cloud is gone: no "Name, any" buttons and no trope radios on the main page.
        expect(screen.queryAllByRole('button', { name: /, (any|included|excluded)$/ })).toEqual([]);
        expect(screen.queryByRole('radio', { name: /^Include / })).toBeNull();
    });

    it.each([
        [{}, 'Any', 'Any'],
        [{ 101: 'include', 102: 'include' }, '2 included', '2 included'],
        [{ 101: 'include', 102: 'include', 103: 'exclude' }, '2 included · 1 excluded', '2 included, 1 excluded'],
        [{ 103: 'exclude' }, '1 excluded', '1 excluded'],
        // An id the catalogue no longer has doesn't filter, so it doesn't count.
        [{ 99999: 'include' }, 'Any', 'Any'],
    ] as Array<[Settings['tropes'], string, string]>)('summarises tropes %j as "%s"', (tropes, text, spoken) => {
        setup({ ...base, tropes });
        expect(tropesBtn().getAttribute('aria-label')).toBe(`Tropes, ${spoken}`);
        expect(tropesBtn().querySelector('.lw-app-pagebtn__summary')!.textContent).toBe(text);
        expect(tropesBtn().querySelector('.lw-app-pagebtn__name')!.textContent).toBe('Tropes');
    });

    it('summarises genres the same way', () => {
        setup({ ...base, genres: { 301: 'exclude' } });
        expect(genresBtn().getAttribute('aria-label')).toBe('Genres, 1 excluded');
        expect(genresBtn().textContent).toContain('1 excluded');
    });

    it('opens no page on first open, so nothing slides', () => {
        setup();
        expect(screen.getByRole('dialog').querySelector('.lw-app-filters__page')!.hasAttribute('data-enter')).toBe(false);
    });
});

describe('sub-pages', () => {
    it.each([
        ['Genres', 'genres', 'Search genres'],
        ['Tropes', 'tropes', 'Search tropes'],
    ] as const)('opens %s with a Filters back button, the title, Clear, the term list and the count', async (title, page, search) => {
        const { page: onPage } = setup();
        await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${title}, `) }));
        expect(onPage).toHaveBeenCalledWith(page);
        const top = screen.getByRole('dialog').querySelector('.lw-app-filters__top')!;
        const back = within(top as HTMLElement).getByRole('button', { name: 'Filters' });
        expect(back.querySelector('svg')).not.toBeNull();
        const heading = screen.getByRole('heading', { name: title });
        expect(top.contains(heading)).toBe(true);
        expect(within(top as HTMLElement).getByRole('button', { name: `Clear ${page}` }).textContent).toBe('Clear');
        expect(within(top as HTMLElement).getByRole('button', { name: 'Close filters' })).toBeTruthy();
        expect(screen.getByRole('searchbox', { name: search })).toBeTruthy();
        expect(applyBtn().textContent).toBe('Show 2 Shows');
        // The main page's controls are gone while a sub-page shows.
        expect(screen.queryByRole('group', { name: 'List order' })).toBeNull();
    });

    it('moves focus to the sub-page title, and names the dialog after it', async () => {
        setup();
        expect(screen.getByRole('dialog', { name: 'Filters' })).toBeTruthy();
        await userEvent.click(genresBtn());
        const heading = screen.getByRole('heading', { name: 'Genres' });
        expect(document.activeElement).toBe(heading);
        expect(screen.getByRole('dialog').getAttribute('aria-labelledby')).toBe(heading.id);
        expect(screen.getByRole('dialog', { name: 'Genres' })).toBeTruthy();
        await userEvent.click(backBtn());
        expect(screen.getByRole('dialog', { name: 'Filters' })).toBeTruthy();
    });

    it('updates the count live as terms are picked', async () => {
        setup();
        await userEvent.click(genresBtn());
        await userEvent.click(radio('Exclude Drama'));
        expect(applyBtn().textContent).toBe('Show 1 Show');
        await userEvent.click(radio('Any Drama'));
        expect(applyBtn().textContent).toBe('Show 2 Shows');
        await userEvent.click(radio('Include Comedy'));
        expect(applyBtn().textContent).toBe('Show 1 Show');
    });

    it('keeps the draft going back with the Filters button, and focuses the button that opened it', async () => {
        const { back, close } = setup();
        await userEvent.click(tropesBtn());
        await userEvent.click(radio('Include Law enforcement'));
        await userEvent.click(radio('Exclude Sex workers'));
        await userEvent.click(backBtn());
        expect(back).toHaveBeenCalledTimes(1);
        expect(close).not.toHaveBeenCalled();
        expect(tropesBtn().getAttribute('aria-label')).toBe('Tropes, 1 included, 1 excluded');
        expect(document.activeElement).toBe(tropesBtn());
        // The main page's own choices survive a sub-page too.
        await userEvent.click(screen.getByRole('switch', { name: /queer character dies/ }));
        await userEvent.click(genresBtn());
        await userEvent.click(backBtn());
        expect(document.activeElement).toBe(genresBtn());
        expect(screen.getByRole('switch', { name: /queer character dies/ }).getAttribute('aria-checked')).toBe('false');
        expect(tropesBtn().getAttribute('aria-label')).toBe('Tropes, 1 included, 1 excluded');
    });

    it('Escape on a sub-page goes back a page; on the main page it closes', async () => {
        const { back, close } = setup();
        await userEvent.click(genresBtn());
        await userEvent.keyboard('{Escape}');
        expect(back).toHaveBeenCalledTimes(1);
        expect(close).not.toHaveBeenCalled();
        expect(screen.getByRole('heading', { name: 'Filters' })).toBeTruthy();
        expect(document.activeElement).toBe(genresBtn());
        await userEvent.keyboard('{Escape}');
        expect(close).toHaveBeenCalledTimes(1);
        expect(back).toHaveBeenCalledTimes(1);
    });

    it('closes from a sub-page with the close button, a tap outside, or the handle, never going back', async () => {
        const { back, close, apply } = setup();
        await userEvent.click(genresBtn());
        await userEvent.click(screen.getByRole('button', { name: 'Close filters' }));
        expect(close).toHaveBeenCalledTimes(1);
        await userEvent.click(screen.getByRole('dialog'));
        expect(close).toHaveBeenCalledTimes(2);
        const grip = screen.getByRole('dialog').querySelector<HTMLElement>('.lw-app-filters__grip')!;
        fireEvent.pointerDown(grip, { pointerId: 1, clientY: 100, isPrimary: true });
        fireEvent.pointerMove(grip, { pointerId: 1, clientY: 220 });
        fireEvent.pointerUp(grip, { pointerId: 1, clientY: 220 });
        expect(close).toHaveBeenCalledTimes(3);
        expect(back).not.toHaveBeenCalled();
        expect(apply).not.toHaveBeenCalled();
    });

    it('applies the whole draft from a sub-page', async () => {
        const { apply } = setup();
        await userEvent.click(screen.getByRole('switch', { name: /queer character dies/ }));
        await userEvent.click(tropesBtn());
        await userEvent.click(radio('Include Law enforcement'));
        await userEvent.click(applyBtn());
        expect(apply).toHaveBeenCalledWith({ ...base, hideQueerDeath: false, tropes: { 101: 'include' } });
    });

    it('Clear sets only that list back to Any, in the draft', async () => {
        const { apply } = setup({ ...base, genres: { 301: 'exclude' }, tropes: { 101: 'include' }, hideQueerDeath: false });
        await userEvent.click(genresBtn());
        expect(radio('Exclude Drama').checked).toBe(true);
        await userEvent.click(screen.getByRole('button', { name: 'Clear genres' }));
        expect(radio('Any Drama').checked).toBe(true);
        await userEvent.click(backBtn());
        expect(genresBtn().getAttribute('aria-label')).toBe('Genres, Any');
        expect(tropesBtn().getAttribute('aria-label')).toBe('Tropes, 1 included');

        await userEvent.click(tropesBtn());
        await userEvent.click(screen.getByRole('button', { name: 'Clear tropes' }));
        await userEvent.click(applyBtn());
        expect(apply).toHaveBeenCalledWith({ ...base, hideQueerDeath: false, genres: {}, tropes: {} });
    });

    it('puts picks first each time a sub-page opens, and keeps rows still while it is open', async () => {
        setup({ ...base, tropes: { 107: 'include', 102: 'exclude' } });
        const names = () => screen.getAllByRole('radiogroup').map((g) => g.getAttribute('aria-label'));
        await userEvent.click(tropesBtn());
        expect(names().slice(0, 2)).toEqual(['Queers died', 'Period drama']);
        await userEvent.click(radio('Include Sex workers'));
        const before = names();
        expect(before.indexOf('Sex workers')).toBeGreaterThan(1);
        await userEvent.click(backBtn());
        await userEvent.click(tropesBtn());
        expect(names().slice(0, 3)).toEqual(['Queers died', 'Sex workers', 'Period drama']);
    });

    it('slides forward into a sub-page and back to the main page', async () => {
        setup();
        const pageEl = () => screen.getByRole('dialog').querySelector('.lw-app-filters__page')!;
        await userEvent.click(genresBtn());
        expect(pageEl().getAttribute('data-enter')).toBe('forward');
        await userEvent.click(backBtn());
        expect(pageEl().getAttribute('data-enter')).toBe('back');
    });

    it('keeps the main page where it was scrolled', async () => {
        setup();
        const body = () => screen.getByRole('dialog').querySelector<HTMLElement>('.lw-app-filters__body')!;
        body().scrollTop = 120;
        fireEvent.scroll(body());
        await userEvent.click(tropesBtn());
        // The sub-page has its own body, starting at the top.
        expect(body().scrollTop).toBe(0);
        await userEvent.click(backBtn());
        expect(body().scrollTop).toBe(120);
    });

    it('wraps Tab inside the panel on a sub-page too', async () => {
        setup();
        await userEvent.click(genresBtn());
        applyBtn().focus();
        await userEvent.tab();
        expect(document.activeElement).toBe(backBtn());
        await userEvent.tab({ shift: true });
        expect(document.activeElement).toBe(applyBtn());
    });

    it('Reset on the main page clears genres picked on a sub-page', async () => {
        const { apply } = setup();
        await userEvent.click(genresBtn());
        await userEvent.click(radio('Exclude Drama'));
        await userEvent.click(backBtn());
        await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
        expect(genresBtn().getAttribute('aria-label')).toBe('Genres, Any');
        await userEvent.click(applyBtn());
        expect(apply).toHaveBeenCalledWith(expect.objectContaining({ genres: {} }));
    });
});
