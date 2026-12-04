// Fails when the build drops the enrollment puzzle's worker (#105).
//
// The puzzle is solved in a module worker (resources/js/store/pow.worker.ts). If the build stops
// emitting it, or the app stops pointing at it, enrolling falls back to the main thread or breaks,
// and nothing else would notice. So, in public/build/manifest.json:
//
// 1. There is a worker entry for pow.worker.ts, and its file exists.
// 2. The app entry, or a chunk it imports, lists that file in its assets. /sw.js precaches
//    exactly those (App\Http\Controllers\SwController), so this is also the offline check.
// 3. The app's built JavaScript names the file, so `new Worker(new URL(...))` resolves to it.
//
// Run after `npm run build:assets`.
import { existsSync, readFileSync } from 'node:fs';

const WORKER_SRC = 'resources/js/store/pow.worker.ts';
const APP_ENTRY = 'resources/js/app/main.tsx';
const MANIFEST = 'public/build/manifest.json';

if (!existsSync(MANIFEST)) {
    console.error(`${MANIFEST} is missing. Run \`npm run build:assets\` first.`);
    process.exit(1);
}

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const fail = (message) => {
    console.error(`Worker chunk check failed: ${message}`);
    process.exit(1);
};

const worker = Object.values(manifest).find((chunk) => chunk.isWorker && chunk.src === WORKER_SRC);
if (!worker) fail(`no worker entry for ${WORKER_SRC} in ${MANIFEST}.`);
if (!existsSync(`public/build/${worker.file}`)) fail(`public/build/${worker.file} is listed but missing.`);

// The entry and every chunk it imports statically, as SwController walks them.
const seen = new Set();
const app = [];
const visit = (key) => {
    if (seen.has(key) || !manifest[key]) return;
    seen.add(key);
    app.push(manifest[key]);
    for (const next of manifest[key].imports ?? []) visit(next);
};
visit(APP_ENTRY);
if (app.length === 0) fail(`no ${APP_ENTRY} entry in ${MANIFEST}.`);

if (!app.some((chunk) => (chunk.assets ?? []).includes(worker.file))) {
    fail(`${worker.file} is not in the app's assets, so /sw.js won't precache it.`);
}

const name = worker.file.split('/').pop();
if (!app.some((chunk) => readFileSync(`public/build/${chunk.file}`, 'utf8').includes(name))) {
    fail(`the app's JavaScript never names ${name}, so nothing loads the worker.`);
}

console.log(`Worker chunk check passed: ${worker.file}.`);
