<?php

namespace Tests\Feature;

use App\Models\CatalogueSnapshot;
use App\Models\Show;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CatalogueSchemaTest extends TestCase
{
    use RefreshDatabase;

    public function test_show_casts_term_lists_to_arrays(): void
    {
        Show::create([
            'id' => 90001,
            'title' => 'The Lantern Years',
            'slug' => 'the-lantern-years',
            'url' => 'https://lezwatchtv.com/show/the-lantern-years/',
            'on_air' => false,
            'tropes' => [101, 102],
            'similar' => [],
            'queer_death' => true,
            'viewer_score' => 4,
        ]);

        $show = Show::find(90001);

        $this->assertSame([101, 102], $show->tropes);
        $this->assertSame([], $show->similar);
        $this->assertTrue($show->queer_death);
        $this->assertSame(4.0, $show->viewer_score);
        $this->assertNull($show->star);
    }

    public function test_show_defaults_we_love_to_false_and_seasons_to_null(): void
    {
        Show::create([
            'id' => 90001,
            'title' => 'The Lantern Years',
            'slug' => 'the-lantern-years',
            'url' => 'https://lezwatchtv.com/show/the-lantern-years/',
            'on_air' => false,
        ]);

        $show = Show::find(90001);

        $this->assertFalse($show->we_love);
        $this->assertNull($show->seasons);

        $show->update(['we_love' => 1, 'seasons' => '3']);
        $show->refresh();

        $this->assertTrue($show->we_love);
        $this->assertSame(3, $show->seasons);
    }

    public function test_snapshot_round_trips_by_kind(): void
    {
        CatalogueSnapshot::create([
            'kind' => CatalogueSnapshot::CATALOGUE,
            'data_version' => 'v1',
            'generated_at' => '2026-12-01T00:00:00Z',
            'body' => '{}',
            'synced_at' => now(),
        ]);

        $this->assertSame('v1', CatalogueSnapshot::of(CatalogueSnapshot::CATALOGUE)->data_version);
        $this->assertNull(CatalogueSnapshot::of(CatalogueSnapshot::AVAILABILITY));
    }
}
