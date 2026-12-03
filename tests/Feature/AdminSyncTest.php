<?php

namespace Tests\Feature;

use App\Catalogue\CatalogueSync;
use App\Catalogue\CatalogueUnavailable;
use App\Models\Show;
use App\Models\SyncRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Tests\Concerns\ActsAsAdmin;
use Tests\Concerns\FakesCatalogueSource;
use Tests\TestCase;

class AdminSyncTest extends TestCase
{
    use ActsAsAdmin, FakesCatalogueSource, RefreshDatabase;

    private function run_(string $status, array $extra = []): SyncRun
    {
        return SyncRun::create(array_merge([
            'trigger' => 'schedule',
            'status' => $status,
            'started_at' => now()->subHour(),
            'finished_at' => $status === SyncRun::STATUS_RUNNING ? null : now()->subHour()->addSeconds(5),
        ], $extra));
    }

    public function test_dashboard_lists_runs_with_failure_reason(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, ['total' => 2266, 'added' => 3, 'updated' => 2263, 'removed' => 0]);
        $this->run_(SyncRun::STATUS_FAILED, ['error' => 'https://lezwatchtv.com returned HTTP 502.']);

        $this->signedInAs()->get($this->adminUrl())
            ->assertOk()
            ->assertSee('Sync log')
            ->assertSee('https://lezwatchtv.com returned HTTP 502.')
            ->assertSee('2,266')
            ->assertSee('Failed')
            ->assertSee('Succeeded');
    }

    public function test_dashboard_shows_newest_first_and_caps_at_50(): void
    {
        for ($i = 1; $i <= 55; $i++) {
            $this->run_(SyncRun::STATUS_FAILED, ['error' => "reason-{$i}-end", 'started_at' => now()->subMinutes(100 - $i)]);
        }

        $response = $this->signedInAs()->get($this->adminUrl())->assertOk();

        $response->assertSeeInOrder(['reason-55-end', 'reason-54-end']);
        $response->assertSee('reason-6-end');
        $response->assertDontSee('reason-5-end');
    }

    public function test_failed_filter_hides_successes(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, ['total' => 777777, 'added' => 0, 'updated' => 0, 'removed' => 0]);
        $this->run_(SyncRun::STATUS_FAILED, ['error' => 'timed out']);

        $this->signedInAs()->get($this->adminUrl().'?failed=1')
            ->assertOk()
            ->assertSee('timed out')
            ->assertDontSee('data-status="succeeded"', false);
    }

    public function test_stalled_run_is_labelled(): void
    {
        $this->run_(SyncRun::STATUS_RUNNING, ['started_at' => now()->subHours(2)]);

        $this->signedInAs()->get($this->adminUrl())->assertOk()->assertSee('Stalled');
    }

    public function test_empty_log_says_so(): void
    {
        $this->signedInAs()->get($this->adminUrl())->assertOk()->assertSee('No syncs recorded yet.');
    }

    public function test_sync_form_carries_csrf_token(): void
    {
        $this->signedInAs()->get($this->adminUrl())
            ->assertOk()
            ->assertSee('action="'.url($this->adminUrl('sync')).'"', false)
            ->assertSee('name="_token"', false);
    }

    public function test_sync_now_runs_and_records_admin_run(): void
    {
        $this->fakeSource();

        $this->signedInAs()->post($this->adminUrl('sync'))
            ->assertRedirect($this->adminUrl())
            ->assertSessionHas('admin.status', 'Synced 9 shows (9 added, 0 updated, 0 removed).');

        $run = SyncRun::sole();
        $this->assertSame('admin', $run->trigger);
        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertSame(9, Show::count());
    }

    public function test_sync_now_reports_failure_reason(): void
    {
        $this->fakeSource(new CatalogueUnavailable('https://lezwatchtv.com returned HTTP 500.'));

        $this->signedInAs()->post($this->adminUrl('sync'))
            ->assertRedirect($this->adminUrl())
            ->assertSessionHas('admin.error', 'Sync failed: https://lezwatchtv.com returned HTTP 500.');

        $this->assertSame(SyncRun::STATUS_FAILED, SyncRun::sole()->status);
    }

    public function test_sync_now_with_held_lock_does_nothing(): void
    {
        $lock = Cache::store(CatalogueSync::LOCK_STORE)->lock(CatalogueSync::LOCK_NAME, 900);
        $this->assertTrue($lock->get());
        $this->fakeSource();

        $this->signedInAs()->post($this->adminUrl('sync'))
            ->assertRedirect($this->adminUrl())
            ->assertSessionHas('admin.error', 'A sync is already running. Check back in a minute.');

        $lock->release();
        $this->assertSame(0, SyncRun::count());
        $this->assertSame(0, Show::count());
    }

    public function test_sync_now_requires_post(): void
    {
        $this->fakeSource();

        $this->signedInAs()->get($this->adminUrl('sync'))->assertMethodNotAllowed();
        $this->assertSame(0, SyncRun::count());
    }

    public function test_sync_now_requires_admin(): void
    {
        $this->fakeSource();

        $this->post($this->adminUrl('sync'))->assertRedirect($this->adminUrl('login'));
        $this->assertSame(0, SyncRun::count());
    }

    public function test_sync_now_rechecks_membership_when_due(): void
    {
        $this->fakeGroup(false);
        $this->fakeSource();

        $this->signedInAs(checkedAt: now()->subDays(2)->getTimestamp())
            ->post($this->adminUrl('sync'))
            ->assertRedirect($this->adminUrl('login'));

        $this->assertSame(0, SyncRun::count());
    }

    public function test_stalled_run_is_the_newest_problem(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, ['error' => 'old', 'started_at' => now()->subDays(3)]);
        $this->run_(SyncRun::STATUS_RUNNING, ['started_at' => now()->subHours(2)]);

        $this->signedInAs()->get($this->adminUrl())
            ->assertOk()
            ->assertSee('data-health="stalled"', false)
            ->assertSeeInOrder(['The newest sync stalled.', '2 hours ago']);
    }

    public function test_a_run_in_progress_is_not_a_failure(): void
    {
        $this->run_(SyncRun::STATUS_RUNNING, ['started_at' => now()->subMinutes(5)]);

        $this->signedInAs()->get($this->adminUrl())
            ->assertOk()
            ->assertSee('data-health="none"', false)
            ->assertSee('A sync is running now.');
    }

    public function test_failed_filter_includes_stalled_runs(): void
    {
        $this->run_(SyncRun::STATUS_RUNNING, ['started_at' => now()->subHours(2)]);
        $this->run_(SyncRun::STATUS_RUNNING, ['started_at' => now()->subMinutes(5)]);

        $this->signedInAs()->get($this->adminUrl().'?failed=1')
            ->assertOk()
            ->assertSee('data-status="stalled"', false)
            ->assertDontSee('data-status="running"', false);
    }

    public function test_sync_now_says_when_routes_are_unchanged(): void
    {
        $this->fakeSource();
        app(CatalogueSync::class)->run('cli');

        $this->signedInAs()->post($this->adminUrl('sync'))
            ->assertSessionHas('admin.status', 'Synced 9 shows (0 added, 0 updated, 0 removed); catalogue unchanged; availability unchanged.');
    }

    public function test_dashboard_shows_route_versions_on_the_status(): void
    {
        $this->fakeSource();
        app(CatalogueSync::class)->run('cli');

        $this->signedInAs()->get($this->adminUrl())
            ->assertOk()
            ->assertSee('title="catalogue sample-catalogue-1 · availability sample-availability-1"', escape: false);
    }

    /** A good sync of the fixture, then one refused for dropping a show. */
    private function refusedDrop(): SyncRun
    {
        $this->fakeSource();
        app(CatalogueSync::class)->run('schedule');

        $this->fakeSource($this->catalogueWithout([90009]));
        $refused = app(CatalogueSync::class)->run('schedule');
        $this->assertTrue($refused->isForceable());

        return $refused;
    }

    public function test_force_requires_admin(): void
    {
        $this->refusedDrop();

        $this->post($this->adminUrl('force'))->assertRedirect($this->adminUrl('login'));
        $this->assertSame(2, SyncRun::count());
        $this->assertSame(9, Show::count());
    }

    public function test_force_requires_post(): void
    {
        $this->refusedDrop();

        $this->signedInAs()->get($this->adminUrl('force'))->assertMethodNotAllowed();
        $this->assertSame(2, SyncRun::count());
    }

    public function test_force_accepts_a_refused_drop_and_logs_who(): void
    {
        $refused = $this->refusedDrop();
        Log::spy();

        $this->signedInAs()->post($this->adminUrl('force'))
            ->assertRedirect($this->adminUrl())
            ->assertSessionHas('admin.status');

        $run = SyncRun::latest('id')->first();
        $this->assertSame('admin', $run->trigger);
        $this->assertSame(SyncRun::STATUS_SUCCEEDED, $run->status);
        $this->assertSame(8, Show::count());
        Log::shouldHaveReceived('info')->with('Admin forced a sync past the shrink guard', [
            'by' => 'mika@lezwatchtv.com',
            'refused_run' => $refused->id,
            'refusal' => $refused->error,
        ])->once();
    }

    public function test_force_refuses_when_the_newest_failure_is_not_a_drop(): void
    {
        $this->refusedDrop();
        $this->run_(SyncRun::STATUS_FAILED, ['started_at' => now(), 'finished_at' => now(), 'error' => 'https://lezwatchtv.com returned HTTP 502.']);
        $this->fakeSource($this->catalogueWithout([90009]));

        $this->signedInAs()->post($this->adminUrl('force'))
            ->assertRedirect($this->adminUrl())
            ->assertSessionHas('admin.error', "The newest sync wasn't refused for a drop, so there's nothing to accept. Nothing was run.");

        $this->assertSame(3, SyncRun::count());
        $this->assertSame(9, Show::count());
    }

    public function test_force_refuses_once_a_later_sync_succeeded(): void
    {
        $this->refusedDrop();
        $this->fakeSource();
        app(CatalogueSync::class)->run('schedule');
        $this->fakeSource($this->catalogueWithout([90009]));

        $this->signedInAs()->post($this->adminUrl('force'))
            ->assertSessionHas('admin.error');

        $this->assertSame(3, SyncRun::count());
        $this->assertSame(9, Show::count());
    }

    public function test_force_with_no_runs_does_nothing(): void
    {
        $this->fakeSource();

        $this->signedInAs()->post($this->adminUrl('force'))->assertSessionHas('admin.error');
        $this->assertSame(0, SyncRun::count());
    }
}
