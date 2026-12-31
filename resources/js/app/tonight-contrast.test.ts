import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'resources/js/app/app.css'), 'utf8');
const tokens = readFileSync(resolve(process.cwd(), 'docs/design/system/tokens.css'), 'utf8');

function darkToken(name: string): string {
    const dark = tokens.match(/\[data-theme="dark"\]\s*\{([^}]+)\}/)?.[1];
    const value = dark?.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
    if (!value) throw new Error(`Missing dark theme token: ${name}`);
    return value;
}

function channels(hex: string): number[] {
    return hex.match(/[0-9a-f]{2}/gi)!.map((channel) => parseInt(channel, 16));
}

function luminance(hex: string): number {
    const [r, g, b] = channels(hex).map((channel) => channel / 255).map((value) =>
        value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(first: string, second: string): number {
    const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
}

describe('Your shows card dark theme contrast', () => {
    it('keeps muted and primary text at WCAG AA contrast on the pink card fill', () => {
        const rule = css.match(/\[data-theme=['"]dark['"]\]\s*\.lw-app-tonight__row--mine[\s\S]*?\}/)?.[0];
        expect(rule).toBeTruthy();
        const percentage = rule?.match(/color-mix\(in srgb, var\(--pink-light\)\s+(\d+)%\s*,\s*var\(--surface\)\)/)?.[1];
        expect(percentage).toBeTruthy();
        const [pink, surface] = [channels(darkToken('pink-light')), channels(darkToken('surface'))];
        const amount = Number(percentage) / 100;
        const background = `#${pink.map((channel, index) => Math.round(channel * amount + surface[index] * (1 - amount)).toString(16).padStart(2, '0')).join('')}`;
        const rateRule = css.match(/\[data-theme=['"]dark['"]\]\s*\.lw-app-tonight__row--mine\s*\+\s*\.lw-app-tonight__rate-row\s+\.lw-app-tonight__rate\s*\{([^}]+)\}/)?.[1];

        expect(contrast(darkToken('ink'), background)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(darkToken('ink-muted'), background)).toBeGreaterThanOrEqual(4.5);
        expect(rateRule).toContain('color: var(--pink-light)');
    });
});
