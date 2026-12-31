import { expect, it } from 'vitest';

// Read from disk: Vitest serves CSS imports, ?raw included, as empty strings.
// The specifier is widened so tsc needs no Node typings.
const fs: { readFileSync(path: URL, encoding: 'utf8'): string } = await import('node:fs' as string);
const css = fs.readFileSync(new URL('../app.css', import.meta.url), 'utf8');

it('marks the current nav item with more than a color', () => {
    const rule = /\.lw-app-nav__item\[aria-current='page'\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    // A bar or underline as well as the color: status is never shown by color alone.
    expect(rule).toMatch(/box-shadow|border-(top|bottom)|text-decoration/);
});

it('shares the nav width between however many items it has, so five fit', () => {
    const nav = /\.lw-app-nav\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const item = /\.lw-app-nav__item\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(nav).toMatch(/display:\s*flex/);
    expect(item).toMatch(/flex:\s*1;/);
});

it('keeps every nav label on one line, even with larger text', () => {
    const item = /\.lw-app-nav__item\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(item).toMatch(/white-space:\s*nowrap/);
});
