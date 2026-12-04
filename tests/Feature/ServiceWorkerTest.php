<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\File;
use Tests\TestCase;

/**
 * /sw.js is built from the Vite manifest. Each test points public_path() at a
 * temporary folder with its own manifest, so the real public/build is never
 * read, replaced or removed.
 */
class ServiceWorkerTest extends TestCase
{
    private string $public;

    /** @var list<string> */
    private array $icons;

    protected function setUp(): void
    {
        parent::setUp();

        $this->public = sys_get_temp_dir().'/lwtv-sw-test-'.bin2hex(random_bytes(6));
        File::makeDirectory($this->public.'/icons', recursive: true);

        // The real icon names, so the test notices if one goes missing from the list.
        // PNGs and the SVG favicon, so the favicon still shows offline.
        $this->icons = collect(File::glob(base_path('public/icons/*.{png,svg}'), GLOB_BRACE))
            ->map(fn ($path) => basename($path))
            ->sort()
            ->values()
            ->all();
        $this->assertContains('lwtv-toaster.svg', $this->icons);
        $this->assertContains('favicon-16.png', $this->icons);
        $this->assertContains('favicon-32.png', $this->icons);
        foreach ($this->icons as $icon) {
            File::put($this->public.'/icons/'.$icon, '');
        }

        $this->app->usePublicPath($this->public);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->public);

        parent::tearDown();
    }

    private function manifest(array $manifest): void
    {
        File::ensureDirectoryExists($this->public.'/build');
        File::put($this->public.'/build/manifest.json', json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }

    private function viteManifest(string $hash = 'abc123'): array
    {
        return [
            'node_modules/@fontsource/oswald/files/oswald-latin-400-normal.woff2' => [
                'file' => 'assets/oswald-latin-400-normal-F0nt.woff2',
                'src' => 'node_modules/@fontsource/oswald/files/oswald-latin-400-normal.woff2',
            ],
            'resources/js/app/main.tsx' => [
                'file' => "assets/main-{$hash}.js",
                'name' => 'main',
                'src' => 'resources/js/app/main.tsx',
                'isEntry' => true,
                'css' => ["assets/main-{$hash}.css"],
                'assets' => ['assets/oswald-latin-400-normal-F0nt.woff2', 'assets/logo-L0g0.svg'],
            ],
        ];
    }

    /** @return array{version: string, files: list<string>} */
    private function build(string $body): array
    {
        $this->assertSame(1, preg_match('/\Aconst BUILD = (\{.*?\});\n/', $body, $m), 'The body must start with the BUILD line.');

        return json_decode($m[1], true, flags: JSON_THROW_ON_ERROR);
    }

    public function test_it_lists_every_build_file_plus_the_shell_manifest_and_icons(): void
    {
        $this->manifest($this->viteManifest());

        $body = $this->get('/sw.js')->assertOk()->getContent();
        $build = $this->build($body);

        $expected = [
            '/',
            '/manifest.webmanifest',
            ...array_map(fn ($icon) => "/icons/{$icon}", $this->icons),
            '/build/assets/oswald-latin-400-normal-F0nt.woff2',
            '/build/assets/main-abc123.js',
            '/build/assets/main-abc123.css',
            '/build/assets/logo-L0g0.svg',
        ];
        $this->assertEqualsCanonicalizing($expected, $build['files']);
        $this->assertSame(count($build['files']), count(array_unique($build['files'])), 'No file is listed twice.');
        $this->assertMatchesRegularExpression('/\A[0-9a-f]{16,}\z/', $build['version']);
    }

    public function test_the_version_changes_when_the_build_changes(): void
    {
        $this->manifest($this->viteManifest('abc123'));
        $first = $this->build($this->get('/sw.js')->getContent())['version'];

        $again = $this->build($this->get('/sw.js')->getContent())['version'];
        $this->assertSame($first, $again, 'The same build gives the same version.');

        $this->manifest($this->viteManifest('def456'));
        $second = $this->build($this->get('/sw.js')->getContent())['version'];

        $this->assertNotSame($first, $second);
    }

    public function test_the_version_changes_when_an_icon_changes(): void
    {
        $this->manifest($this->viteManifest());
        $before = $this->build($this->get('/sw.js')->getContent());

        File::put($this->public.'/icons/'.$this->icons[0], 'a new icon');
        $after = $this->build($this->get('/sw.js')->getContent());

        $this->assertSame($before['files'], $after['files'], 'The file list is the same.');
        $this->assertNotSame($before['version'], $after['version']);
    }

    public function test_the_version_changes_when_the_web_app_manifest_changes(): void
    {
        $this->manifest($this->viteManifest());
        File::put($this->public.'/manifest.webmanifest', '{"name": "LezWatch.TV"}');
        $before = $this->build($this->get('/sw.js')->getContent());

        File::put($this->public.'/manifest.webmanifest', '{"name": "LezWatch.TV", "short_name": "LezWatch"}');
        $after = $this->build($this->get('/sw.js')->getContent());

        $this->assertSame($before['files'], $after['files'], 'The file list is the same.');
        $this->assertNotSame($before['version'], $after['version']);
    }

    public function test_it_never_sends_the_admin_path(): void
    {
        $this->manifest($this->viteManifest());

        foreach (['secret-door-7f3a9c', ''] as $path) {
            config(['admin.path' => $path]);
            $body = $this->get('/sw.js')->assertOk()->getContent();

            $this->assertStringContainsString("\nconst ADMIN_PATH = null;\n", $body);
        }

        config(['admin.path' => 'secret-door-7f3a9c']);
        $this->assertStringNotContainsString('secret-door-7f3a9c', $this->get('/sw.js')->getContent());
    }

    public function test_the_body_is_a_classic_script_with_the_routing_and_the_handlers(): void
    {
        $this->manifest($this->viteManifest());

        $body = $this->get('/sw.js')->getContent();

        $this->assertDoesNotMatchRegularExpression('/^\s*(export|import)\b/m', $body);
        $this->assertStringContainsString('function route(url, method, adminPath, origin, staticFiles = [])', $body);
        foreach (['install', 'activate', 'fetch', 'message'] as $event) {
            $this->assertStringContainsString("addEventListener('{$event}'", $body);
        }
        $this->assertStringNotContainsString('clients.claim', $body);
        $this->assertSame(1, substr_count($body, 'skipWaiting('), 'skipWaiting is called in one place: the skip-waiting message.');

        // The routing comes before the worker that calls it, and both are served whole.
        $routing = strpos($body, 'function route(');
        $worker = strpos($body, "addEventListener('install'");
        $this->assertNotFalse($routing);
        $this->assertLessThan($worker, $routing);
    }

    public function test_the_headers_are_exact(): void
    {
        $this->manifest($this->viteManifest());

        $response = $this->get('/sw.js')->assertOk();

        $this->assertSame('application/javascript', $response->headers->get('Content-Type'));
        $this->assertSame('no-cache, private', $response->headers->get('Cache-Control'));
        $this->assertSame('/', $response->headers->get('Service-Worker-Allowed'));
    }

    public function test_it_sets_no_cookies(): void
    {
        $this->manifest($this->viteManifest());
        // The admin page is only here to start a session; its assets don't matter.
        $this->withoutVite();

        $this->get('/secret-door/login')->assertOk();
        $response = $this->get('/sw.js')->assertOk();

        $this->assertSame([], $response->headers->getCookies());
    }

    public function test_it_is_unavailable_without_a_build(): void
    {
        $response = $this->get('/sw.js')->assertStatus(503);

        $this->assertSame('no-cache, private', $response->headers->get('Cache-Control'));
        $this->assertStringNotContainsString('const BUILD', $response->getContent());
        $this->assertSame([], $response->headers->getCookies());
    }

    public function test_it_is_unavailable_with_an_unreadable_manifest(): void
    {
        File::ensureDirectoryExists($this->public.'/build');
        File::put($this->public.'/build/manifest.json', '{not json');

        $this->get('/sw.js')->assertStatus(503);
    }

    public function test_it_is_unavailable_without_the_app_entry(): void
    {
        $manifest = $this->viteManifest();
        unset($manifest['resources/js/app/main.tsx']);
        $this->manifest($manifest);

        $this->get('/sw.js')->assertStatus(503);
    }

    public function test_it_caches_what_the_app_imports_but_never_the_admin_bundle(): void
    {
        $manifest = $this->viteManifest();
        $manifest['resources/js/app/main.tsx']['imports'] = ['_shared-Sh4r.js'];
        $manifest['resources/js/app/main.tsx']['dynamicImports'] = ['resources/js/app/screens/Results.tsx'];
        $manifest['_shared-Sh4r.js'] = ['file' => 'assets/shared-Sh4r.js'];
        $manifest['resources/js/app/screens/Results.tsx'] = [
            'file' => 'assets/Results-R3s.js',
            'isDynamicEntry' => true,
            'imports' => ['resources/js/app/main.tsx'],
            'css' => ['assets/Results-R3s.css'],
        ];
        // The admin shares a font with the app and also has files of its own.
        $manifest['node_modules/bootstrap-icons/font/fonts/bootstrap-icons.woff2'] = [
            'file' => 'assets/bootstrap-icons-Ic0n.woff2',
            'src' => 'node_modules/bootstrap-icons/font/fonts/bootstrap-icons.woff2',
        ];
        $manifest['resources/js/admin/admin.ts'] = [
            'file' => 'assets/admin-Adm1n.js',
            'isEntry' => true,
            'imports' => ['_shared-Sh4r.js'],
            'css' => ['assets/admin-Adm1n.css'],
            'assets' => ['assets/oswald-latin-400-normal-F0nt.woff2', 'assets/bootstrap-icons-Ic0n.woff2'],
        ];
        $this->manifest($manifest);

        $files = $this->build($this->get('/sw.js')->assertOk()->getContent())['files'];

        foreach (['shared-Sh4r.js', 'Results-R3s.js', 'Results-R3s.css', 'oswald-latin-400-normal-F0nt.woff2'] as $file) {
            $this->assertContains("/build/assets/{$file}", $files);
        }
        foreach ($files as $file) {
            $this->assertStringNotContainsString('admin', $file);
            $this->assertStringNotContainsString('bootstrap-icons', $file);
        }
    }
}
