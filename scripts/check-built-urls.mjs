// Fails when the built app could make a third-party request.
//
// 1. Every absolute URL in public/build/**/*.{js,css} must be on the allowlist. The
//    allowed ones are text, not requests: React's error-decoder links, XML namespaces, the
//    Floating UI link in Bootstrap's error messages, and the TMDB and JustWatch credit links, and the
//    Help screen's feedback and privacy links, and the app's own address, for the move notice.
// 2. Inside resources/js/app/**, only data.ts may call fetch(), XMLHttpRequest or
//    sendBeacon, so the app's only requests are the two it makes there.
//
// Run after `npm run build:assets`.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

// React's error links are matched by prefix (they carry a query string). The namespaces
// must match exactly, so `.../svg.evil.example` fails.
const ALLOWED_PREFIXES = [
    'https://react.dev/errors/',
    'https://reactjs.org/docs/error-decoder.html',
];
const ALLOWED_EXACT = [
    'http://www.w3.org/2000/svg',
    'http://www.w3.org/1998/Math/MathML',
    'http://www.w3.org/1999/xhtml',
    'http://www.w3.org/1999/xlink',
    'http://www.w3.org/XML/1998/namespace',
    // Text in the admin's Bootstrap errors ("Bootstrap's menus require Floating UI (...)").
    'https://floating-ui.com',
    // The credit links under setup step 1's service grid. Links a person may follow, not requests.
    'https://www.themoviedb.org/',
    'https://www.justwatch.com/',
    // The same TMDB credit with its language added. The minifier writes the base URL into the
    // template string, so the match stops at the `${` where the language is filled in.
    'https://www.themoviedb.org/?language=',
    // The Help screen's links: the LezWatch.TV feedback form and privacy notes.
    // Links a person may follow, not requests.
    'https://lezwatchtv.com/web-apps/',
    'https://lezwatchtv.com/web-apps/#feedback',
    'https://lezwatchtv.com/web-apps/privacy/',
    'https://github.com/LezWatch/pwa',
    // The app's own address since 1.3.0. On the old address, the move notice links to it
    // and the app sends people with nothing to move there (resources/js/app/move.ts).
    // A page to go to, not a request.
    'https://lezwatchtv.app',
];

function walk(dir, keep) {
    const found = [];
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
            found.push(...walk(path, keep));
        } else if (keep(path)) {
            found.push(path);
        }
    }
    return found;
}

const problems = [];

if (!existsSync('public/build')) {
    console.error('public/build is missing. Run `npm run build:assets` first.');
    process.exit(1);
}

for (const file of walk('public/build', (p) => /\.(js|css)$/.test(p))) {
    const text = readFileSync(file, 'utf8');
    for (const [url] of text.matchAll(/https?:\/\/[^\s"'`)\\<>$]+/g)) {
        if (!ALLOWED_EXACT.includes(url) && !ALLOWED_PREFIXES.some((allowed) => url.startsWith(allowed))) {
            problems.push(`${file}: unexpected URL ${url}`);
        }
    }
}

const NETWORK = /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/;
const sources = walk('resources/js/app', (p) => /\.(ts|tsx|js|jsx)$/.test(p) && !/\.test\.[tj]sx?$/.test(p));
for (const file of sources) {
    if (relative('.', file) === 'resources/js/app/data.ts') continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
        if (NETWORK.test(line)) {
            problems.push(`${relative('.', file)}:${i + 1}: network call outside data.ts`);
        }
    });
}

if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
}
console.log('Built URL check passed.');
