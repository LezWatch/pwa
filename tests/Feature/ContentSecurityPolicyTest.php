<?php

namespace Tests\Feature;

use App\Catalogue\CatalogueSync;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\FakesCatalogueSource;
use Tests\TestCase;

class ContentSecurityPolicyTest extends TestCase
{
    use FakesCatalogueSource, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // CI runs PHPUnit before the asset build, so there is no Vite manifest.
        $this->withoutVite();
    }

    public function test_app_shell_sends_the_policy(): void
    {
        $policy = $this->get('/')->assertOk()->assertHeader('Content-Security-Policy')
            ->headers->get('Content-Security-Policy');

        foreach (["default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "worker-src 'self'", "connect-src 'self'"] as $directive) {
            $this->assertStringContainsString($directive, $policy);
        }
        $this->assertStringNotContainsString("'unsafe-inline'", $policy);
        $this->assertStringNotContainsString("'unsafe-eval'", $policy);
    }

    public function test_service_worker_and_api_send_it_too(): void
    {
        $this->fakeSource();
        app(CatalogueSync::class)->run('cli');

        $this->get('/sw.js')->assertHeader('Content-Security-Policy');
        $this->get('/api/shows')->assertOk()->assertHeader('Content-Security-Policy');
    }

    public function test_report_only_switch(): void
    {
        config(['app.csp_report_only' => true]);

        $policy = $this->get('/')
            ->assertHeader('Content-Security-Policy-Report-Only')
            ->assertHeaderMissing('Content-Security-Policy')
            ->headers->get('Content-Security-Policy-Report-Only');

        $this->assertStringContainsString("script-src 'self'", $policy);
    }

    public function test_admin_login_sends_it(): void
    {
        $this->get('/secret-door/login')->assertOk()->assertHeader('Content-Security-Policy');
    }
}
