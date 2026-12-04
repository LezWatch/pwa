// Runs the app with the test fixtures as its API, with no Laravel and no Docker.
// For layout checks in a browser: npm run preview:fixtures, then open http://localhost:5199/.
// See docs/runbooks/phone-layout-check.md.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const fixture = (name) => readFileSync(new URL(`tests/Fixtures/app/${name}`, import.meta.url), 'utf8');
const api = { '/api/shows': 'catalogue.json', '/api/availability': 'availability.json' };

// The same shell as resources/views/app.blade.php, without the Blade.
const shell = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>LezWatch.TV (fixtures)</title>
    <script type="module" src="/resources/js/app/main.tsx"></script>
</head>
<body><div id="app"></div></body>
</html>`;

export default defineConfig({
    root,
    plugins: [
        react(),
        {
            name: 'lwtv-fixtures',
            configureServer(server) {
                server.middlewares.use(async (req, res, next) => {
                    const url = (req.url ?? '').split('?')[0];
                    if (url in api) {
                        res.setHeader('Content-Type', 'application/json');
                        res.end(fixture(api[url]));
                        return;
                    }
                    // No service worker here: it would cache this dev server's files.
                    if (url === '/sw.js') {
                        res.statusCode = 404;
                        res.end();
                        return;
                    }
                    if (req.method === 'GET' && (req.headers.accept ?? '').includes('text/html')) {
                        res.setHeader('Content-Type', 'text/html');
                        res.end(await server.transformIndexHtml(url, shell));
                        return;
                    }
                    next();
                });
            },
        },
    ],
    server: { port: 5199, strictPort: true },
});
