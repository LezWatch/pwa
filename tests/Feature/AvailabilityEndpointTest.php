<?php

namespace Tests\Feature;

use App\Catalogue\AppCatalogueContract;
use App\Catalogue\CatalogueSync;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\FakesCatalogueSource;
use Tests\TestCase;

class AvailabilityEndpointTest extends TestCase
{
    use FakesCatalogueSource, RefreshDatabase;

    private const ETAG = '"sample-availability-1.sample-catalogue-1"';

    private function seedSnapshots(?array $catalogue = null): void
    {
        $this->fakeSource($catalogue);
        app(CatalogueSync::class)->run('cli', force: true);
    }

    public function test_api_serves_the_stored_availability(): void
    {
        $this->seedSnapshots();

        $response = $this->getJson('/api/availability')->assertOk()->assertHeader('Content-Type', 'application/json');

        $this->assertSame([], AppCatalogueContract::availabilityViolations($response->json(), $this->catalogueFixture()));
        $this->assertSame('sample-availability-1', $response->json('data_version'));
    }

    public function test_api_sends_etag_and_no_cache(): void
    {
        $this->seedSnapshots();

        $response = $this->getJson('/api/availability')->assertOk()->assertHeader('ETag', self::ETAG);

        $this->assertStringContainsString('no-cache', $response->headers->get('Cache-Control'));
    }

    public function test_matching_if_none_match_gives_304(): void
    {
        $this->seedSnapshots();

        foreach ([self::ETAG, 'W/'.self::ETAG, '"x", '.self::ETAG] as $header) {
            $response = $this->get('/api/availability', ['If-None-Match' => $header])->assertStatus(304);
            $this->assertSame('', $response->getContent(), $header);
        }
    }

    public function test_stale_if_none_match_gives_200(): void
    {
        $this->seedSnapshots();

        $this->get('/api/availability', ['If-None-Match' => '"sample-availability-1"'])->assertOk();
    }

    public function test_not_synced_gives_503(): void
    {
        $this->getJson('/api/availability')
            ->assertStatus(503)
            ->assertHeader('Retry-After', '3600')
            ->assertExactJson(['error' => 'not_synced']);
    }

    public function test_etag_changes_when_catalogue_recleans(): void
    {
        $this->seedSnapshots();
        $this->seedSnapshots($this->catalogueWithout([90009]));

        $response = $this->get('/api/availability', ['If-None-Match' => self::ETAG])
            ->assertOk()
            ->assertHeader('ETag', '"sample-availability-1.sample-catalogue-2"');

        $this->assertArrayNotHasKey('90009', $response->json('shows'));
    }

    public function test_api_sets_no_cookies(): void
    {
        $this->seedSnapshots();

        $this->assertFalse($this->getJson('/api/availability')->assertOk()->headers->has('Set-Cookie'));
    }
}
