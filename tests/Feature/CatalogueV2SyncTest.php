<?php

namespace Tests\Feature;

use App\Catalogue\AppCatalogueContract;
use App\Catalogue\CatalogueSync;
use App\Catalogue\CatalogueUnavailable;
use App\Models\CatalogueSnapshot;
use App\Models\Show;
use App\Models\SyncRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Tests\Concerns\FakesCatalogueSource;
use Tests\TestCase;

class CatalogueV2SyncTest extends TestCase
{
    use FakesCatalogueSource, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Log::spy();
    }

    private function sync(bool $force = false): SyncRun
    {
        return app(CatalogueSync::class)->run('cli', $force);
    }

    /** @return array<string, mixed> */
    private function stored(string $kind): array
    {
        return json_decode(CatalogueSnapshot::of($kind)->body, true);
    }

    public function test_first_sync_stores_shows_and_both_snapshots(): void
    {
        $this->fakeSource();

        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertSame([9, 9, 0, 0], [$run->total, $run->added, $run->updated, $run->removed]);
        $this->assertSame('sample-catalogue-1', $run->catalogue_version);
        $this->assertSame('sample-availability-1', $run->availability_version);
        $this->assertTrue($run->catalogue_changed);
        $this->assertTrue($run->availability_changed);
        $this->assertSame(0, $run->availability_dropped);

        $this->assertSame(9, Show::count());
        $show = Show::find(90001);
        $this->assertSame('The Lantern Years', $show->title);
        $this->assertSame(2019, $show->year_start);
        $this->assertSame(2023, $show->year_end);
        $this->assertSame('gold', $show->star);
        $this->assertSame([102], $show->tropes);
        $this->assertSame([90002], $show->similar);
        $this->assertSame(84, $show->lwtv_score);

        $catalogue = $this->stored(CatalogueSnapshot::CATALOGUE);
        $this->assertSame([], AppCatalogueContract::catalogueViolations($catalogue));
        $this->assertSame([], AppCatalogueContract::availabilityViolations($this->stored(CatalogueSnapshot::AVAILABILITY), $catalogue));
        $this->assertSame('sample-catalogue-1', CatalogueSnapshot::of(CatalogueSnapshot::AVAILABILITY)->catalogue_version);
    }

    public function test_same_versions_skip_both(): void
    {
        $this->fakeSource();
        $this->sync();
        $syncedAt = CatalogueSnapshot::of(CatalogueSnapshot::CATALOGUE)->synced_at;

        $this->travel(1)->hours();
        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertFalse($run->catalogue_changed);
        $this->assertFalse($run->availability_changed);
        $this->assertSame([9, 0, 0, 0], [$run->total, $run->added, $run->updated, $run->removed]);
        $this->assertTrue($syncedAt->eq(CatalogueSnapshot::of(CatalogueSnapshot::CATALOGUE)->synced_at));
        $this->assertTrue($syncedAt->eq(CatalogueSnapshot::of(CatalogueSnapshot::AVAILABILITY)->synced_at));
    }

    public function test_catalogue_violation_keeps_everything(): void
    {
        $this->fakeSource();
        $this->sync();
        $before = [CatalogueSnapshot::of('catalogue')->body, CatalogueSnapshot::of('availability')->body];

        $bad = $this->catalogueFixture();
        $bad['data_version'] = 'sample-catalogue-2';
        $bad['shows'][0]['trigger'] = 'medium';
        $bad['shows'][0]['title'] = 'Changed';
        $this->fakeSource($bad);
        $this->availabilityCalls = 0;

        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_FAILED, $run->status);
        $this->assertStringStartsWith('catalogue failed the contract: shows[0].trigger', $run->error);
        $this->assertStringEndsWith('(1 in all)', $run->error);
        $this->assertSame('The Lantern Years', Show::find(90001)->title);
        $this->assertSame($before, [CatalogueSnapshot::of('catalogue')->body, CatalogueSnapshot::of('availability')->body]);
        $this->assertSame(0, $this->availabilityCalls);
    }

    public function test_contract_error_lists_at_most_ten_violations(): void
    {
        $bad = $this->catalogueFixture();
        foreach ($bad['shows'] as &$show) {
            $show['trigger'] = 'medium';
            $show['star'] = 'platinum';
        }
        unset($show);
        $this->fakeSource($bad);

        $run = $this->sync();

        $this->assertSame(10, substr_count($run->error, '; ') + 1);
        $this->assertStringEndsWith('(18 in all)', $run->error);
        Log::shouldHaveReceived('error')->withArgs(fn ($message, $context) => count($context['violations'] ?? []) === 18);
    }

    public function test_availability_violation_keeps_new_catalogue_and_old_availability(): void
    {
        $this->fakeSource();
        $this->sync();
        $oldAvailability = CatalogueSnapshot::of('availability')->body;

        $catalogue = $this->catalogueFixture();
        $catalogue['data_version'] = 'sample-catalogue-2';
        $catalogue['shows'][0]['title'] = 'Renamed';
        $availability = $this->availabilityFixture();
        $availability['data_version'] = 'sample-availability-2';
        $availability['shows']['90001']['US']['stream'] = [8];
        $this->fakeSource($catalogue, $availability);

        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_FAILED, $run->status);
        $this->assertStringStartsWith('availability failed the contract: shows.90001.US.stream', $run->error);
        $this->assertSame('Renamed', Show::find(90001)->title);
        $this->assertSame('sample-catalogue-2', CatalogueSnapshot::of('catalogue')->data_version);
        $this->assertSame($oldAvailability, CatalogueSnapshot::of('availability')->body);
    }

    public function test_stray_availability_shows_are_dropped(): void
    {
        $availability = $this->availabilityFixture();
        $availability['shows']['99999'] = ['US' => ['flatrate' => [8]]];
        $this->fakeSource(null, $availability);

        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertSame(1, $run->availability_dropped);
        $this->assertArrayNotHasKey('99999', $this->stored(CatalogueSnapshot::AVAILABILITY)['shows']);
        $this->assertSame('sample-availability-1', CatalogueSnapshot::of('availability')->data_version);
    }

    public function test_new_catalogue_recleans_unchanged_availability(): void
    {
        $this->fakeSource();
        $this->sync();

        $this->fakeSource($this->catalogueWithout([90009]));
        $run = $this->sync(force: true);

        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertTrue($run->availability_changed);
        $this->assertSame(1, $run->availability_dropped);
        $this->assertArrayNotHasKey('90009', $this->stored(CatalogueSnapshot::AVAILABILITY)['shows']);
        $this->assertSame('sample-catalogue-2', CatalogueSnapshot::of('availability')->catalogue_version);
    }

    public function test_failed_availability_fetch_is_recleaned_next_run(): void
    {
        $this->fakeSource();
        $this->sync();

        $this->fakeSource($this->catalogueWithout([90009]), new CatalogueUnavailable('availability down'));
        $failed = $this->sync(force: true);
        $this->assertSame(SyncRun::STATUS_FAILED, $failed->status);
        $this->assertSame(8, Show::count());

        $this->fakeSource($this->catalogueWithout([90009]));
        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertFalse($run->catalogue_changed);
        $this->assertTrue($run->availability_changed);
        $this->assertArrayNotHasKey('90009', $this->stored(CatalogueSnapshot::AVAILABILITY)['shows']);
    }

    public function test_shows_removed_upstream_are_deleted(): void
    {
        $this->fakeSource();
        $this->sync();

        $this->fakeSource($this->catalogueWithout([90009]));
        $run = $this->sync(force: true);

        $this->assertSame([8, 0, 8, 1], [$run->total, $run->added, $run->updated, $run->removed]);
        $this->assertNull(Show::find(90009));
    }

    public function test_fetch_error_keeps_everything(): void
    {
        $this->fakeSource();
        $this->sync();
        $before = [CatalogueSnapshot::of('catalogue')->body, CatalogueSnapshot::of('availability')->body];

        $this->fakeSource(new CatalogueUnavailable('https://lwtv.local returned HTTP 500.'));
        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_FAILED, $run->status);
        $this->assertSame('https://lwtv.local returned HTTP 500.', $run->error);
        $this->assertSame(9, Show::count());
        $this->assertSame($before, [CatalogueSnapshot::of('catalogue')->body, CatalogueSnapshot::of('availability')->body]);
    }

    private function seedShows(int $count): void
    {
        for ($id = 1; $id <= $count; $id++) {
            Show::create(['id' => 80000 + $id, 'title' => "Old {$id}", 'slug' => "old-{$id}", 'url' => "https://lwtv.local/show/old-{$id}/", 'on_air' => false]);
        }
    }

    public function test_empty_catalogue_fails_and_keeps_everything(): void
    {
        $this->fakeSource();
        $this->sync();

        $empty = $this->catalogueWithout(range(90001, 90009));
        $this->assertSame([], AppCatalogueContract::catalogueViolations($empty));
        $this->fakeSource($empty);
        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_FAILED, $run->status);
        $this->assertSame('catalogue has 0 shows, down from 9; run lwtv:sync --force to accept it', $run->error);
        $this->assertSame(9, Show::count());
        $this->assertSame('sample-catalogue-1', CatalogueSnapshot::of('catalogue')->data_version);
    }

    public function test_drop_over_ten_percent_fails(): void
    {
        $this->fakeSource();
        $this->sync();

        $this->fakeSource($this->catalogueWithout([90009]));
        $this->availabilityCalls = 0;
        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_FAILED, $run->status);
        $this->assertSame('catalogue has 8 shows, down from 9; run lwtv:sync --force to accept it', $run->error);
        $this->assertSame(9, Show::count());
        $this->assertSame(0, $this->availabilityCalls);
    }

    public function test_drop_of_exactly_ten_percent_passes(): void
    {
        $this->seedShows(10);
        $this->fakeSource();

        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertSame(9, Show::count());
    }

    public function test_force_accepts_a_big_drop(): void
    {
        $this->fakeSource();
        $this->sync();

        $this->fakeSource($this->catalogueWithout(range(90001, 90009)));
        $run = $this->sync(force: true);

        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertSame(0, Show::count());
    }

    public function test_first_sync_over_v1_rows_writes_everything(): void
    {
        foreach (range(90001, 90009) as $id) {
            Show::create(['id' => $id, 'title' => "v1 {$id}", 'slug' => "v1-{$id}", 'url' => "https://lwtv.local/show/v1-{$id}/", 'on_air' => false]);
        }
        $this->fakeSource();

        $run = $this->sync();

        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertTrue($run->catalogue_changed);
        $this->assertSame([9, 0, 9, 0], [$run->total, $run->added, $run->updated, $run->removed]);
        $this->assertSame('gold', Show::find(90001)->star);
        $this->assertSame('The Lantern Years', Show::find(90001)->title);
    }

    public function test_empty_table_is_never_blocked(): void
    {
        $this->fakeSource($this->catalogueWithout(range(90002, 90009)));

        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $this->sync()->status);
        $this->assertSame(1, Show::count());
    }
}
