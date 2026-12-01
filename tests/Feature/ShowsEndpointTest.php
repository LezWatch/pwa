<?php

namespace Tests\Feature;

use App\Catalogue\AppCatalogueContract;
use App\Catalogue\CatalogueSync;
use App\Models\Show;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\FakesCatalogueSource;
use Tests\TestCase;

class ShowsEndpointTest extends TestCase
{
    use FakesCatalogueSource, RefreshDatabase;

    private function seedSnapshots(): void
    {
        $this->fakeSource();
        app(CatalogueSync::class)->run('cli');
    }

    private function show(int $id, string $title, bool $onAir = false): Show
    {
        $slug = str($title)->slug()->toString();

        return Show::create([
            'id' => $id,
            'title' => $title,
            'slug' => $slug,
            'url' => "https://lwtv.local/show/{$slug}/",
            'on_air' => $onAir,
        ]);
    }

    public function test_api_serves_the_stored_catalogue(): void
    {
        $this->seedSnapshots();

        $response = $this->getJson('/api/shows')->assertOk()->assertHeader('Content-Type', 'application/json');

        $this->assertSame([], AppCatalogueContract::catalogueViolations($response->json()));
        $this->assertSame('sample-catalogue-1', $response->json('data_version'));
        $this->assertCount(9, $response->json('shows'));
    }

    public function test_api_sends_etag_and_no_cache(): void
    {
        $this->seedSnapshots();

        $response = $this->getJson('/api/shows')->assertOk()->assertHeader('ETag', '"sample-catalogue-1"');

        $this->assertStringContainsString('no-cache', $response->headers->get('Cache-Control'));
    }

    public function test_matching_if_none_match_gives_304(): void
    {
        $this->seedSnapshots();

        foreach (['"sample-catalogue-1"', 'W/"sample-catalogue-1"', '"x", "sample-catalogue-1"'] as $header) {
            $response = $this->get('/api/shows', ['If-None-Match' => $header])->assertStatus(304);
            $this->assertSame('', $response->getContent(), $header);
        }
    }

    public function test_stale_if_none_match_gives_200(): void
    {
        $this->seedSnapshots();

        $this->get('/api/shows', ['If-None-Match' => '"sample-catalogue-0"'])->assertOk();
    }

    public function test_not_synced_gives_503(): void
    {
        $this->getJson('/api/shows')
            ->assertStatus(503)
            ->assertHeader('Retry-After', '3600')
            ->assertExactJson(['error' => 'not_synced']);
    }

    public function test_unicode_title_round_trips(): void
    {
        $catalogue = $this->catalogueFixture();
        $catalogue['shows'][0]['title'] = 'Mädchen’s 🌈';
        $this->fakeSource($catalogue);
        app(CatalogueSync::class)->run('cli');

        $response = $this->get('/api/shows')->assertOk();

        $this->assertStringContainsString('"title":"Mädchen’s 🌈"', $response->getContent());
        $this->assertSame([], AppCatalogueContract::catalogueViolations(json_decode($response->getContent(), true)));
    }

    public function test_api_sets_no_cookies(): void
    {
        $this->seedSnapshots();

        $response = $this->getJson('/api/shows')->assertOk();

        $this->assertFalse($response->headers->has('Set-Cookie'));
    }

    public function test_home_lists_show_titles(): void
    {
        $this->show(1, 'Alpha', true);
        $this->show(2, 'Beta');

        $this->get('/')
            ->assertOk()
            ->assertSeeInOrder(['Alpha', 'On air', 'Beta'])
            ->assertSee('href="https://lwtv.local/show/alpha/"', escape: false);
    }

    public function test_home_explains_when_empty(): void
    {
        $this->get('/')
            ->assertOk()
            ->assertSee('No shows yet. Run php artisan lwtv:sync.');
    }
}
