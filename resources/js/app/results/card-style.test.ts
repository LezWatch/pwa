import { expect, it } from 'vitest';

// Read from disk: Vitest serves CSS imports, ?raw included, as empty strings.
// The specifier is widened so tsc needs no Node typings.
const fs: { readFileSync(path: URL, encoding: 'utf8'): string } = await import('node:fs' as string);
const css = fs.readFileSync(new URL('../app.css', import.meta.url), 'utf8');
const rule = (selector: string) =>
    new RegExp(`${selector.replace(/[.[\]()]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

// The design system's meter is one row (label, an 80px-minimum bar, number), about
// 164px wide. A half-width card at 390px has about 141px, so it clips the number.
it('stacks the score meter in a card: label and number on top, the bar below', () => {
    expect(rule('.lw-card .lw-score')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto/);
    expect(rule('.lw-card .lw-score__track')).toMatch(/grid-column:\s*1\s*\/\s*-1/);
    expect(rule('.lw-card .lw-score__track')).toMatch(/grid-row:\s*2/);
    expect(rule('.lw-card .lw-score__num')).toMatch(/grid-row:\s*1/);
    // N/A sits where the number would, not across the missing bar.
    expect(rule('.lw-card .lw-score__na')).toMatch(/grid-column:\s*2/);
});

it('colors the watched mark green, with the white edge the purple header needs', () => {
    expect(rule('.lw-app-titlewatched')).toMatch(/color:\s*var\(--green\)/);
    expect(rule('.lw-app-titlewatched')).toMatch(/stroke:\s*#fff/);
});
