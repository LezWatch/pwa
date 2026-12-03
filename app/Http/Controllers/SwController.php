<?php

namespace App\Http\Controllers;

use JsonException;
use Symfony\Component\HttpFoundation\Response;

/**
 * Serves /sw.js: the build's file list and a null admin path as two globals,
 * then resources/js/sw-routing.js and resources/js/sw.js.
 *
 * The admin path is a secret, and /sw.js is public, so it is never sent. The
 * worker's routing is an allowlist: the admin path is never cached anyway.
 *
 * The worker's code lives only in those two files, never in a view, so a
 * change to it always gets the high-risk review.
 */
class SwController extends Controller
{
    public function show(): Response
    {
        $files = $this->buildFiles();

        // Without a build there is nothing to cache. A failed update check
        // leaves a phone's current worker in place, which is what we want.
        if ($files === null) {
            return response('The app has not been built.', 503, [
                'Content-Type' => 'text/plain; charset=UTF-8',
                'Cache-Control' => 'no-cache',
            ]);
        }

        $build = ['version' => $this->version($files), 'files' => $files];

        $body = 'const BUILD = '.json_encode($build, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR).";\n"
            ."const ADMIN_PATH = null;\n"
            ."\n"
            .$this->withoutExports(file_get_contents(resource_path('js/sw-routing.js')))
            ."\n"
            .file_get_contents(resource_path('js/sw.js'));

        return response($body, 200, [
            'Content-Type' => 'application/javascript',
            // Always ask the server, so a new build (or the way out) reaches phones at once.
            'Cache-Control' => 'no-cache',
            'Service-Worker-Allowed' => '/',
        ]);
    }

    /**
     * Everything the worker pre-caches, as root-relative URLs: the shell page,
     * the web app manifest, the icons, and every built file in Vite's manifest.
     *
     * @return list<string>|null null when there is no readable build.
     */
    private function buildFiles(): ?array
    {
        $path = public_path('build/manifest.json');
        if (! is_file($path)) {
            return null;
        }

        try {
            $manifest = json_decode((string) file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }
        if (! is_array($manifest) || $manifest === []) {
            return null;
        }

        $files = ['/', '/manifest.webmanifest'];

        foreach ($this->icons() as $icon) {
            $files[] = '/icons/'.basename($icon);
        }

        foreach ($manifest as $chunk) {
            if (! is_array($chunk)) {
                continue;
            }
            $built = [$chunk['file'] ?? null, ...($chunk['css'] ?? []), ...($chunk['assets'] ?? [])];
            foreach ($built as $file) {
                if (is_string($file) && $file !== '') {
                    $files[] = '/build/'.ltrim($file, '/');
                }
            }
        }

        return array_values(array_unique($files));
    }

    /**
     * A hash of the file list and of the bytes behind the files whose names
     * never change: Vite's manifest (which names every hashed build file),
     * the shell page's view, the web app manifest and the icons. A deploy
     * that changes any of them gets a new worker, so phones get the new shell.
     *
     * @param  list<string>  $files
     */
    private function version(array $files): string
    {
        // Keyed by a stable name, not the absolute path, so every server agrees.
        $sources = [
            'build/manifest.json' => public_path('build/manifest.json'),
            'views/app.blade.php' => resource_path('views/app.blade.php'),
            'manifest.webmanifest' => public_path('manifest.webmanifest'),
        ];
        foreach ($this->icons() as $icon) {
            $sources['icons/'.basename($icon)] = $icon;
        }

        $parts = $files;
        foreach ($sources as $name => $source) {
            $parts[] = $name.' '.(is_file($source) ? hash_file('sha256', $source) : 'missing');
        }

        return substr(hash('sha256', implode("\n", $parts)), 0, 16);
    }

    /** @return list<string> the icon files, sorted. */
    private function icons(): array
    {
        $icons = glob(public_path('icons/*.png')) ?: [];
        sort($icons);

        return $icons;
    }

    /** sw-routing.js uses `export function` so Vitest can import it; a classic worker script can't. */
    private function withoutExports(string $source): string
    {
        return preg_replace('/^export\s+(?=(?:async\s+)?(?:function|const|let|class)\b)/m', '', $source);
    }
}
