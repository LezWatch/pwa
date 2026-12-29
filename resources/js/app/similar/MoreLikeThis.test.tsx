// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import availabilityFixture from '../../../../tests/Fixtures/app/availability.json';
import catalogueFixture from '../../../../tests/Fixtures/app/catalogue.json';
import { defaultSettings, type Settings } from '../../store';
import { NO_MARKS, type Marks } from '../results/marks';
import { catalogue as build, show } from '../search/test-helpers';
import { yearsText } from '../search/TitleSearch';
import type { Availability, Catalogue } from '../types';
import { MoreLikeThis } from './MoreLikeThis';

const fixture = () => structuredClone(catalogueFixture) as Catalogue;
const availability = () => structuredClone(availabilityFixture) as Availability;
const base: Settings = { ...defaultSettings(), setupComplete: true, region: 'US', services: 'all', hideQueerDeath: false };

afterEach(cleanup);

function draw({
    id = 90001,
    c = fixture(),
    a = availability() as Availability | null,
    settings = base,
    marks = NO_MARKS as Marks,
    onOpen = vi.fn(),
} = {}) {
    const view = render(<MoreLikeThis showId={id} catalogue={c} availability={a} settings={settings} marks={marks} onOpen={onOpen} />);
    return { ...view, c, onOpen };
}
const rows = () => within(screen.getByRole('region', { name: 'More like this' })).getAllByRole('listitem');
const row = (title: string) => rows().find((r) => within(r).queryByText(title, { exact: false }))!;

it('lists picked shows first, with "Picked by LWTV"', () => {
    const { c } = draw();
    const diamond = c.shows.find((s) => s.id === 90002)!;
    expect(within(rows()[0]).getByRole('link').textContent).toContain('Diamond Girls');
    expect(within(rows()[0]).getByText(`${yearsText(diamond)} · Picked by LWTV`)).toBeTruthy();
});

it('names what a tag-only row shares', () => {
    draw();
    // Velvet Hours shares only a trope with The Lantern Years.
    expect(within(row('Velvet Hours')).getByText(/· Period drama$/)).toBeTruthy();
});

it('draws at most 6 rows', () => {
    const seed = show('Seed', { genres: [1] });
    const others = Array.from({ length: 10 }, (_, i) => show(`Other ${i}`, { genres: [1] }));
    draw({ id: seed.id, c: build([seed, ...others], { genres: { 1: 'Drama' } }), a: null });
    expect(rows()).toHaveLength(6);
});

it('leaves out Not for me and filtered shows', () => {
    draw({ marks: { ...NO_MARKS, hidden: new Set([90002]) }, settings: { ...base, triggers: 'hide-high' } });
    const text = screen.getByRole('region', { name: 'More like this' }).textContent!;
    expect(text).not.toContain('Diamond Girls');
    expect(text).not.toContain('Northbound');
    expect(text).toContain('Velvet Hours');
    // A black-star show needs showAnti, like the list.
    expect(text).not.toContain('Cross Fade');
});

it('sets "Only shows I\'ve rated" aside', () => {
    draw({ settings: { ...base, ratedOnly: true } });
    expect(rows().length).toBeGreaterThan(0);
});

it("says when a show isn't on the person's services, and only when that can be known", () => {
    draw({ settings: { ...base, services: [] } });
    for (const r of rows()) expect(within(r).getByText('Not on your services')).toBeTruthy();
    cleanup();
    draw({ settings: { ...base, services: [], region: null } });
    expect(screen.queryByText('Not on your services')).toBeNull();
});

it('draws nothing when no show is like this one', () => {
    const lone = show('Lone', { genres: [1] });
    const { container } = draw({ id: lone.id, c: build([lone, show('Else', { genres: [2] })], { genres: { 1: 'A', 2: 'B' } }) });
    expect(container.innerHTML).toBe('');
});

it('opens a row on a plain click, and leaves a modified click to the browser', () => {
    const { onOpen } = draw();
    const link = within(rows()[0]).getByRole('link');
    expect(link.getAttribute('href')).toBe('/show/90002');
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(onOpen).not.toHaveBeenCalled();
    expect(fireEvent.click(link)).toBe(false);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 90002 }));
});

it('shows the watched check', () => {
    draw({ marks: { ...NO_MARKS, watched: new Set([90002]) } });
    expect(within(rows()[0]).getByRole('img', { name: 'Watched' })).toBeTruthy();
});
