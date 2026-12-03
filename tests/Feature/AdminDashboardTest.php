<?php

namespace Tests\Feature;

use App\Models\CatalogueSnapshot;
use App\Models\SyncRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\ActsAsAdmin;
use Tests\TestCase;

/** The redesigned sync dashboard: the status box, the tiles, the 7-day strip and the run log. */
class AdminDashboardTest extends TestCase
{
    use ActsAsAdmin, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // 19:30 UTC: the 0 */6 schedule's next run is midnight.
        $this->travelTo('2026-12-03 19:30:00');
    }

    private function run_(string $status, string $startedAt, array $extra = []): SyncRun
    {
        $started = now()->parse($startedAt);

        return SyncRun::create(array_merge([
            'trigger' => 'schedule',
            'status' => $status,
            'started_at' => $started,
            'finished_at' => $status === SyncRun::STATUS_RUNNING ? null : $started->copy()->addSeconds(4),
        ], $extra));
    }

    private function dashboard(): string
    {
        return $this->signedInAs()->get($this->adminUrl())->assertOk()->getContent();
    }

    public function test_no_runs_says_none_yet(): void
    {
        $this->assertStringContainsString('No syncs yet', $this->dashboard());
    }

    public function test_healthy_when_the_newest_finished_run_succeeded(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, '2026-12-03 12:00', ['error' => 'old trouble']);
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 18:00', ['total' => 2266]);

        $html = $this->dashboard();

        $this->assertStringContainsString('data-health="healthy"', $html);
        $this->assertStringContainsString('All good', $html);
        $this->assertStringContainsString('2,266 shows', $html);
        $this->assertStringContainsString('Next scheduled sync 00:00 UTC', $html);
    }

    public function test_failing_when_the_newest_finished_run_failed(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 12:00', ['total' => 2266]);
        $this->run_(SyncRun::STATUS_FAILED, '2026-12-03 18:00', ['error' => 'https://lezwatchtv.com returned HTTP 502.']);

        $html = $this->dashboard();

        $this->assertStringContainsString('data-health="failing"', $html);
        $this->assertStringContainsString('Serving the last good copy', $html);
        $this->assertStringContainsString('Last success', $html);
        $this->assertStringNotContainsString('--force', $html);
        $this->assertStringNotContainsString('id="force-sync"', $html);
        $this->assertStringNotContainsString('Accept the drop once', $html);
    }

    public function test_a_refusal_that_force_accepts_shows_the_command(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, '2026-12-03 18:00', [
            'error' => 'catalogue has 1180 shows, down from 2266; run lwtv:sync --force to accept it',
        ]);

        $html = $this->dashboard();

        $this->assertStringContainsString('data-health="failing"', $html);
        $this->assertStringContainsString('php artisan lwtv:sync --force', $html);
    }

    public function test_stalled_when_the_newest_run_never_finished(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 12:00');
        $this->run_(SyncRun::STATUS_RUNNING, '2026-12-03 18:00');

        $this->assertStringContainsString('data-health="stalled"', $this->dashboard());
    }

    public function test_a_run_in_progress_does_not_change_the_health(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 18:00');
        $this->run_(SyncRun::STATUS_RUNNING, '2026-12-03 19:28');

        $html = $this->dashboard();

        $this->assertStringContainsString('data-health="healthy"', $html);
        $this->assertStringContainsString('A sync is running now', $html);
    }

    public function test_tiles_show_what_the_app_serves(): void
    {
        foreach ([CatalogueSnapshot::CATALOGUE => 'c4e1a9', CatalogueSnapshot::AVAILABILITY => '7b02f3'] as $kind => $version) {
            CatalogueSnapshot::create([
                'kind' => $kind, 'data_version' => $version, 'generated_at' => '2026-12-03T16:49:00Z',
                'body' => '{}', 'synced_at' => '2026-12-03 16:49:00',
            ]);
        }
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 18:00', ['total' => 2266]);

        $html = $this->dashboard();

        $this->assertStringContainsString('c4e1a9', $html);
        $this->assertStringContainsString('7b02f3', $html);
        $this->assertStringContainsString('2026-12-03 16:49 UTC', $html);
    }

    public function test_the_strip_counts_the_last_seven_days_only(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, '2026-11-20 06:00', ['error' => 'too old']);
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-01 06:00');
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-02 06:00');
        $this->run_(SyncRun::STATUS_FAILED, '2026-12-03 06:00', ['error' => 'boom']);
        $this->run_(SyncRun::STATUS_RUNNING, '2026-12-03 12:00');

        $this->assertStringContainsString('2 succeeded, 1 failed, 1 stalled', $this->dashboard());
    }

    public function test_the_log_says_what_each_run_did(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 06:00', ['catalogue_changed' => false, 'availability_changed' => false]);
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 12:00', ['catalogue_changed' => true, 'availability_changed' => true]);
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 18:00', [
            'catalogue_changed' => false, 'availability_changed' => true, 'availability_dropped' => 3,
        ]);

        $html = $this->dashboard();

        $this->assertStringContainsString('No change, skipped', $html);
        $this->assertStringContainsString('Catalogue and availability changed', $html);
        $this->assertStringContainsString('Availability changed, 3 shows dropped', $html);
    }

    public function test_a_failed_run_says_what_happened_with_its_error_alone(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, '2026-12-03 18:00', ['error' => 'https://lezwatchtv.com returned HTTP 502.']);

        $html = $this->dashboard();

        $this->assertStringContainsString('<span class="sync-log-error is-only">https://lezwatchtv.com returned HTTP 502.</span>', $html);
        $this->assertSame(1, substr_count($html, '>Failed<'), 'Only the badge should say Failed.');
    }

    public function test_the_log_shows_how_long_a_run_took(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 18:00', ['finished_at' => '2026-12-03 18:00:11']);
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 12:00', ['finished_at' => '2026-12-03 12:02:30']);

        $html = $this->dashboard();

        $this->assertStringContainsString('11 s', $html);
        $this->assertStringContainsString('2 min 30 s', $html);
    }

    public function test_the_filter_marks_the_view_it_is_on(): void
    {
        $this->assertMatchesRegularExpression('#<a[^>]+aria-current="page"[^>]*>All runs</a>#', $this->dashboard());

        $html = $this->signedInAs()->get($this->adminUrl().'?failed=1')->assertOk()->getContent();
        $this->assertMatchesRegularExpression('#<a[^>]+aria-current="page"[^>]*>Failed and stalled</a>#', $html);
    }

    public function test_a_refusal_that_force_accepts_offers_the_button_with_its_numbers(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, '2026-12-03 18:00', [
            'error' => 'catalogue has 1180 shows, down from 2266; run lwtv:sync --force to accept it',
        ]);

        $html = $this->dashboard();

        $this->assertStringContainsString('data-bs-target="#force-sync"', $html);
        $this->assertStringContainsString('<dialog class="dialog" id="force-sync"', $html);
        $this->assertStringContainsString('action="'.url($this->adminUrl('force')).'"', $html);
        $this->assertStringContainsString('The new catalogue has 1,180 shows, down from 2,266.', $html);
        $this->assertStringContainsString('skips the shrink guard for this one run', $html);
    }

    public function test_an_availability_refusal_states_its_numbers(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, '2026-12-03 18:00', [
            'error' => 'availability lists 1200 shows the catalogue lacks, of 2266; run lwtv:sync --force to accept it',
        ]);

        $this->assertStringContainsString("The new availability file lists 2,266 shows, and 1,200 of them aren't in the catalogue.", html_entity_decode($this->dashboard(), ENT_QUOTES));
    }

    public function test_no_force_button_when_healthy_or_stalled(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, '2026-12-03 18:00', ['total' => 2266]);
        $this->assertStringNotContainsString('force-sync', $this->dashboard());

        $this->run_(SyncRun::STATUS_RUNNING, '2026-12-03 18:30');
        $html = $this->dashboard();
        $this->assertStringContainsString('data-health="stalled"', $html);
        $this->assertStringNotContainsString('force-sync', $html);
    }
}
