import type { JSX } from 'react';
import type { RatingValue } from '../../store';

// The five rating faces. Paths are from Bootstrap Icons (MIT, https://icons.getbootstrap.com):
// emoji-angry, emoji-frown, emoji-neutral, emoji-smile and emoji-heart-eyes. They're copied in
// rather than loaded, so the phone doesn't download the icon font for five glyphs.

export type FaceWord = 'Hate' | 'Dislike' | 'Meh' | 'Like' | 'Love';

export interface Face {
    /** What's stored and sent. The wire still calls it `stars`. */
    value: RatingValue;
    /** The face's name, and its accessible name: the icon itself is hidden. */
    word: FaceWord;
    Icon: () => JSX.Element;
}

const props = {
    viewBox: '0 0 16 16',
    width: 32,
    height: 32,
    fill: 'currentColor',
    'aria-hidden': true,
    focusable: false,
} as const;

const RING = 'M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16';

const face = (d: string) => () => (
    <svg {...props}>
        <path d={RING} />
        <path d={d} />
    </svg>
);

export const FACES: readonly Face[] = [
    {
        value: 1,
        word: 'Hate',
        Icon: face(
            'M4.285 12.433a.5.5 0 0 0 .683-.183A3.5 3.5 0 0 1 8 10.5c1.295 0 2.426.703 3.032 1.75a.5.5 0 0 0 .866-.5A4.5 4.5 0 0 0 8 9.5a4.5 4.5 0 0 0-3.898 2.25.5.5 0 0 0 .183.683m6.991-8.38a.5.5 0 1 1 .448.894l-1.009.504c.176.27.285.64.285 1.049 0 .828-.448 1.5-1 1.5s-1-.672-1-1.5c0-.247.04-.48.11-.686a.502.502 0 0 1 .166-.761zm-6.552 0a.5.5 0 0 0-.448.894l1.009.504A1.94 1.94 0 0 0 5 6.5C5 7.328 5.448 8 6 8s1-.672 1-1.5c0-.247-.04-.48-.11-.686a.502.502 0 0 0-.166-.761z',
        ),
    },
    {
        value: 2,
        word: 'Dislike',
        Icon: face(
            'M4.285 12.433a.5.5 0 0 0 .683-.183A3.5 3.5 0 0 1 8 10.5c1.295 0 2.426.703 3.032 1.75a.5.5 0 0 0 .866-.5A4.5 4.5 0 0 0 8 9.5a4.5 4.5 0 0 0-3.898 2.25.5.5 0 0 0 .183.683M7 6.5C7 7.328 6.552 8 6 8s-1-.672-1-1.5S5.448 5 6 5s1 .672 1 1.5m4 0c0 .828-.448 1.5-1 1.5s-1-.672-1-1.5S9.448 5 10 5s1 .672 1 1.5',
        ),
    },
    {
        value: 3,
        word: 'Meh',
        Icon: face(
            'M4 10.5a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 0-1h-7a.5.5 0 0 0-.5.5m3-4C7 5.672 6.552 5 6 5s-1 .672-1 1.5S5.448 8 6 8s1-.672 1-1.5m4 0c0-.828-.448-1.5-1-1.5s-1 .672-1 1.5S9.448 8 10 8s1-.672 1-1.5',
        ),
    },
    {
        value: 4,
        word: 'Like',
        Icon: face(
            'M4.285 9.567a.5.5 0 0 1 .683.183A3.5 3.5 0 0 0 8 11.5a3.5 3.5 0 0 0 3.032-1.75.5.5 0 1 1 .866.5A4.5 4.5 0 0 1 8 12.5a4.5 4.5 0 0 1-3.898-2.25.5.5 0 0 1 .183-.683M7 6.5C7 7.328 6.552 8 6 8s-1-.672-1-1.5S5.448 5 6 5s1 .672 1 1.5m4 0c0 .828-.448 1.5-1 1.5s-1-.672-1-1.5S9.448 5 10 5s1 .672 1 1.5',
        ),
    },
    {
        value: 5,
        word: 'Love',
        Icon: face(
            'M11.315 10.014a.5.5 0 0 1 .548.736A4.5 4.5 0 0 1 7.965 13a4.5 4.5 0 0 1-3.898-2.25.5.5 0 0 1 .548-.736h.005l.017.005.067.015.252.055c.215.046.515.108.857.169.693.124 1.522.242 2.152.242s1.46-.118 2.152-.242a27 27 0 0 0 1.109-.224l.067-.015.017-.004.005-.002zM4.756 4.566c.763-1.424 4.02-.12.952 3.434-4.496-1.596-2.35-4.298-.952-3.434m6.488 0c1.398-.864 3.544 1.838-.952 3.434-3.067-3.554.19-4.858.952-3.434',
        ),
    },
];

export function faceOf(value: RatingValue): Face {
    return FACES[value - 1];
}

/** The viewers' vibe: the average rounded to the nearest face, .5 up. A missing or non-finite average shows Meh, never a blank or a confident face. */
export function vibeOf(average: number): Face {
    if (!Number.isFinite(average)) return faceOf(3);
    return faceOf(Math.min(5, Math.max(1, Math.round(average))) as RatingValue);
}
