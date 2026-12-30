import { expect, it } from 'vitest';
import source from './help.md?raw';
import { parseInline, parseSections } from './markdown';

it('splits sections on ## headings, and paragraphs on blank lines', () => {
    const md = '## One\n\nFirst para\ncontinued.\n\nSecond.\n\n## Two\nRight under the heading.\n';
    expect(parseSections(md)).toEqual([
        { heading: 'One', paragraphs: [[{ text: 'First para continued.' }], [{ text: 'Second.' }]] },
        { heading: 'Two', paragraphs: [[{ text: 'Right under the heading.' }]] },
    ]);
});

it('skips HTML comments and text before the first heading', () => {
    expect(parseSections('<!-- notes\n\nfor editors -->\nStray.\n\n## Only\n\nBody.')).toEqual([
        { heading: 'Only', paragraphs: [[{ text: 'Body.' }]] },
    ]);
});

it('turns https links into links, and leaves anything else as text', () => {
    expect(parseInline('See [the notes](https://example.test/a) now.')).toEqual([
        { text: 'See ' },
        { text: 'the notes', href: 'https://example.test/a' },
        { text: ' now.' },
    ]);
    for (const line of ['[x](http://example.test)', '[x](javascript:alert(1))', '<b>bold</b>', '**bold**']) {
        expect(parseInline(line)).toEqual([{ text: line }]);
    }
});

it('the Help copy has the five sections from #130 and Usage counts (#171), the availability credit, feedback last, none empty', () => {
    const sections = parseSections(source);
    expect(sections.map((s) => s.heading)).toEqual([
        'Tonight',
        'What is this app?',
        'Where does the streaming information come from?',
        'Who made this?',
        'Data retention',
        'Usage counts',
        'What are ratings for?',
        'Submit feedback',
    ]);
    for (const s of sections) expect(s.paragraphs.length).toBeGreaterThan(0);
});
