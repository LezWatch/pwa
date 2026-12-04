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
