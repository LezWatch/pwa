// A script file (no top-level import/export), so these declarations are global.
type LezWatchDesign = typeof import('./design-types');

interface Window {
    React: typeof import('react');
    LezWatch: LezWatchDesign;
}

declare module '*/bundle.js';
