import { expect, it } from 'vitest';

// Read from disk: Vitest serves CSS imports, ?raw included, as empty strings.
// The specifier is widened so tsc needs no Node typings.
const fs: { readFileSync(path: URL, encoding: 'utf8'): string } = await import('node:fs' as string);
const css = fs.readFileSync(new URL('../app.css', import.meta.url), 'utf8');
const rule = (selector: string) => new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

// At 390x844 the panel ran taller than the screen, and scrolling it hid Filters, Reset and close.
it('scrolls the filter sheet body, not the whole panel', () => {
    expect(rule('.lw-app-filters')).toMatch(/overflow:\s*hidden/);
    expect(rule('.lw-app-filters__body')).toMatch(/overflow-y:\s*auto/);
    // Without min-height: 0 a flex child grows to fit its content and never scrolls.
    expect(rule('.lw-app-filters__body')).toMatch(/min-height:\s*0/);
});

it('makes the apply button full width, as in the B2 design, and at least 44px tall', () => {
    expect(rule('.lw-app-filters__apply .lw-btn')).toMatch(/(?:^|[;\s])width:\s*100%/);
    expect(rule('.lw-app-filters__apply .lw-btn')).toMatch(/min-height:\s*2\.75rem/);
});

it('lets only the handle strip take a drag, so the body still scrolls', () => {
    expect(rule('.lw-app-filters__grip')).toMatch(/touch-action:\s*none/);
    expect(rule('.lw-app-filters__body')).not.toMatch(/touch-action/);
});

// A phone never shows `cursor: wait`, so while a vote is sending the faces must look disabled too.
it('dims the rating faces while a vote is sending', () => {
    expect(rule('.lw-app-ratesheet__value:has(input:disabled)')).toMatch(/opacity:\s*0?\.5/);
});

// Each page of the sheet holds the scrolling body, so it must shrink like the body does.
it('lets a sheet page shrink so its body still scrolls', () => {
    expect(rule('.lw-app-filters__page')).toMatch(/min-height:\s*0/);
    expect(rule('.lw-app-filters__page')).toMatch(/flex-direction:\s*column/);
});

it('slides between pages, and not at all with reduced motion', () => {
    expect(rule(".lw-app-filters__page[data-enter='forward']")).toMatch(/animation:\s*lw-app-page-forward/);
    expect(rule(".lw-app-filters__page[data-enter='back']")).toMatch(/animation:\s*lw-app-page-back/);
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.lw-app-filters__page\[data-enter\]\s*\{\s*animation:\s*none;/;
    expect(css).toMatch(reduced);
});

it('makes the Genres and Tropes buttons full width and well over 44px tall', () => {
    expect(rule('.lw-app-pagebtn')).toMatch(/(?:^|[;\s])width:\s*100%/);
    expect(rule('.lw-app-pagebtn')).toMatch(/min-height:\s*3\.5rem/);
    expect(rule('.lw-app-filters__back')).toMatch(/min-height:\s*2\.75rem/);
});

it('drops the old trope chip styles', () => {
    expect(css).not.toMatch(/\.lw-app-trope\b/);
});

// Otherwise the sheet's top drops when a short sub-page replaces the taller main page.
it('keeps a sub-page at the sheet’s full height', () => {
    expect(rule('.lw-app-filters--sub')).toMatch(/height:\s*90dvh/);
});

// Setup renders the restore sheet inside its screen, before the sticky Continue bar. Both are
// positioned, so without a z-index the bar drew over the sheet and took the Restore tap. Fixed in 1.3.0.
it('stacks every sheet above the setup footer and the bottom nav', () => {
    const z = Number(/z-index:\s*(\d+)/.exec(rule('.lw-app-sheet'))?.[1] ?? 0);
    // Above anything else in app.css that sets one.
    const others = [...css.matchAll(/z-index:\s*(\d+)/g)].map((m) => Number(m[1])).filter((n) => n !== z);
    expect(z).toBeGreaterThan(Math.max(0, ...others));
});
