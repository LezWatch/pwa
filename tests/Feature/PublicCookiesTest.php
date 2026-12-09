<?php

namespace Tests\Feature;

use App\Catalogue\CatalogueSync;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\FakesCatalogueSource;
use Tests\TestCase;

/**
 * Privacy rule: the public app sets no cookies at all. No session, no CSRF
 * token, nothing a browser would keep.
 */
class PublicCookiesTest extends TestCase
{
    use FakesCatalogueSource, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();

        // The API routes answer 503 until a sync has stored something.
        $this->fakeSource();
        app(CatalogueSync::class)->run('cli');
    }

    public static function publicUrls(): array
    {
        return [
            'home' => ['/'],
            'setup' => ['/setup/1'],
            'api' => ['/api/shows'],
            'availability' => ['/api/availability'],
            'health' => ['/up'],
        ];
    }

    #[DataProvider('publicUrls')]
    public function test_public_page_sets_no_cookies(string $url): void
    {
        $response = $this->get($url)->assertOk();

        $this->assertSame([], array_map(
            fn ($c) => $c->getName(),
            $response->headers->getCookies(),
        ));
    }

    #[DataProvider('publicUrls')]
    public function test_public_page_sets_no_cookies_after_an_admin_request(string $url): void
    {
        $this->get('/secret-door/login')->assertOk();

        $this->assertSame([], array_map(
            fn ($c) => $c->getName(),
            $this->get($url)->headers->getCookies(),
        ));
    }

    /** The anonymous usage counts (#171): POST only, with the body each one expects. */
    public static function usageUrls(): array
    {
        return [
            'usage' => ['/api/usage', ['version' => '0.5.1', 'installed' => true, 'features' => ['rated']]],
            'usage errors' => ['/api/usage/errors', ['version' => '0.5.1', 'kinds' => ['store']]],
        ];
    }

    #[DataProvider('usageUrls')]
    public function test_usage_counts_set_no_cookies(string $url, array $body): void
    {
        $this->get('/secret-door/login')->assertOk();

        $counted = $this->postJson($url, $body)->assertNoContent();
        $refused = $this->postJson($url, ['nope' => true])->assertStatus(422);

        $this->assertSame([], $counted->headers->getCookies());
        $this->assertSame([], $refused->headers->getCookies());
    }

    public function test_service_worker_sets_no_cookies(): void
    {
        // A throwaway public folder with a build, so the real public/build is never touched.
        $public = sys_get_temp_dir().'/lwtv-cookies-test-'.bin2hex(random_bytes(6));
        File::ensureDirectoryExists($public.'/build');
        File::put($public.'/build/manifest.json', json_encode(['resources/js/app/main.tsx' => ['file' => 'assets/main.js']]));
        $this->app->usePublicPath($public);

        try {
            $first = $this->get('/sw.js')->assertOk();
            $this->get('/secret-door/login')->assertOk();
            $after = $this->get('/sw.js')->assertOk();

            $this->assertSame([], $first->headers->getCookies());
            $this->assertSame([], $after->headers->getCookies());
        } finally {
            File::deleteDirectory($public);
        }
    }

    public function test_home_works_without_an_app_key(): void
    {
        config(['app.key' => '']);
        $this->app->forgetInstance('encrypter');

        $this->get('/')->assertOk();
    }

    public function test_cookie_driver_admin_cookies_do_not_leak_into_later_requests(): void
    {
        // Production's cookie driver queues the session payload on the cookie
        // jar. A long-lived worker must not carry it into the next request.
        config(['session.driver' => 'cookie']);
        app('session')->forgetDrivers();
        app()->forgetInstance('session.store');

        $this->get('/secret-door/login')->assertOk();

        $this->assertSame([], array_map(
            fn ($c) => $c->getName(),
            $this->get('/')->headers->getCookies(),
        ));
        $this->assertSame([], app('cookie')->getQueuedCookies());
    }
}
