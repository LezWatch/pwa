/**
 * Just enough Markdown for the Help copy: `## ` sections, paragraphs and https links.
 * The result is data that React renders as text, so nothing in the file becomes HTML.
 */

export type Inline = { text: string } | { text: string; href: string };

export interface Section {
    heading: string;
    paragraphs: Inline[][];
}

const LINK = /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;

export function parseInline(line: string): Inline[] {
    const parts: Inline[] = [];
    let at = 0;
    for (const m of line.matchAll(LINK)) {
        if (m.index > at) parts.push({ text: line.slice(at, m.index) });
        parts.push({ text: m[1], href: m[2] });
        at = m.index + m[0].length;
    }
    if (at < line.length) parts.push({ text: line.slice(at) });
    return parts;
}

export function parseSections(source: string): Section[] {
    const sections: Section[] = [];
    const text = source.replace(/<!--[\s\S]*?-->/g, '');
    for (const block of text.split(/\n\s*\n/)) {
        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
        if (lines.length === 0) continue;
        const heading = /^##\s+(.+)$/.exec(lines[0]);
        if (heading) {
            sections.push({ heading: heading[1], paragraphs: [] });
            lines.shift();
            if (lines.length === 0) continue;
        }
        // Text before the first heading has no section to sit in, so it's dropped.
        sections.at(-1)?.paragraphs.push(parseInline(lines.join(' ')));
    }
    return sections;
}
