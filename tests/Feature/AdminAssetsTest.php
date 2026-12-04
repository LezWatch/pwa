<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Tests\Concerns\ActsAsAdmin;
use Tests\TestCase;

/**
 * The admin loads Bootstrap, its icons and the brand fonts from our own /build/,
 * never from a CDN, and never loads the PWA's bundle. It has no inline styles
 * or scripts either, so a strict Content-Security-Policy stays possible.
 *
 * Vite reads a manifest written to a temporary public folder, so the real
 * public/build is never needed, read or replaced.
 */
class AdminAssetsTest extends TestCase
{
    use ActsAsAdmin, RefreshDatabase;

    private string $public;

    protected function setUp(): void
    {
        parent::setUp();

        $this->public = sys_get_temp_dir().'/lwtv-admin-assets-'.bin2hex(random_bytes(6));
        File::ensureDirectoryExists($this->public.'/build');
        File::put($this->public.'/build/manifest.json', json_encode([
            'resources/js/admin/admin.ts' => [
                'file' => 'assets/admin-Adm1n.js',
                'src' => 'resources/js/admin/admin.ts',
                'isEntry' => true,
                'css' => ['assets/admin-Adm1n.css'],
            ],
            'resources/js/app/main.tsx' => [
                'file' => 'assets/main-M41n.js',
                'src' => 'resources/js/app/main.tsx',
                'isEntry' => true,
                'css' => ['assets/main-M41n.css'],
            ],
        ], JSON_UNESCAPED_SLASHES));

        $this->app->usePublicPath($this->public);
        $this->withVite();
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->public);

        parent::tearDown();
    }

    /** @return list<string> every src and href on script, link and img tags. */
    private function assetUrls(string $html): array
    {
        preg_match_all('/<(?:script|link|img)\b[^>]*?\b(?:src|href)="([^"]*)"/i', $html, $m);

        return $m[1];
    }

    public function test_pages_load_only_our_own_built_assets(): void
    {
        $pages = [
            'login' => $this->get($this->adminUrl('login')),
            'dashboard' => $this->signedInAs()->get($this->adminUrl()),
        ];

        $ownHost = parse_url(config('app.url'), PHP_URL_HOST);

        foreach ($pages as $name => $response) {
            $html = $response->assertOk()->getContent();
            $urls = $this->assetUrls($html);

            $this->assertContains(asset('build/assets/admin-Adm1n.js'), $urls, "{$name} should load the admin script.");
            $this->assertContains(asset('build/assets/admin-Adm1n.css'), $urls, "{$name} should load the admin styles.");
            $this->assertStringNotContainsString('main-M41n', $html, "{$name} loaded the PWA's bundle.");
            $this->assertStringContainsString('<link rel="icon" type="image/svg+xml" href="/icons/lwtv-toaster.svg">', $html, "{$name} should use the toaster favicon.");
            $this->assertStringContainsString('<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png">', $html, "{$name} should link the PNG favicon.");
            $this->assertStringContainsString('<link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16.png">', $html, "{$name} should link the small PNG favicon.");

            foreach ($urls as $url) {
                $host = parse_url($url, PHP_URL_HOST);
                $path = (string) parse_url($url, PHP_URL_PATH);
                $this->assertTrue($host === null || $host === $ownHost, "{$name} loads {$url} from another host.");
                $this->assertMatchesRegularExpression('#^/(build|icons)/#', $path, "{$name} loads {$url} from outside /build/ and /icons/.");
            }

            $this->assertDoesNotMatchRegularExpression('/<style\b/i', $html, "{$name} has an inline <style>.");
            $this->assertDoesNotMatchRegularExpression('/<script\b(?![^>]*\bsrc=)[^>]*>/i', $html, "{$name} has an inline <script>.");
        }
    }
}
