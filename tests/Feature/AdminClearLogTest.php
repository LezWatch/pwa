<?php

namespace Tests\Feature;

use App\Models\SyncRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Tests\Concerns\ActsAsAdmin;
use Tests\TestCase;

class AdminClearLogTest extends TestCase
{
    use ActsAsAdmin, RefreshDatabase;

    private function run_(string $status, int $minutesAgo, array $extra = []): SyncRun
    {
        return SyncRun::create(array_merge([
            'trigger' => 'schedule',
            'status' => $status,
            'started_at' => now()->subMinutes($minutesAgo),
            'finished_at' => $status === SyncRun::STATUS_RUNNING ? null : now()->subMinutes($minutesAgo)->addSeconds(5),
        ], $extra));
    }

    public function test_clear_requires_admin(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, 60);

        $this->post($this->adminUrl('clear'))->assertRedirect($this->adminUrl('login'));
        $this->assertSame(1, SyncRun::count());
    }

    public function test_clear_requires_post(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, 60);

        $this->signedInAs()->get($this->adminUrl('clear'))->assertMethodNotAllowed();
        $this->assertSame(1, SyncRun::count());
    }

    public function test_clear_keeps_newest_success_and_runs_in_progress(): void
    {
        Log::spy();

        $oldSuccess = $this->run_(SyncRun::STATUS_SUCCEEDED, 600, ['total' => 2200]);
        $newestSuccess = $this->run_(SyncRun::STATUS_SUCCEEDED, 300, ['total' => 2266]);
        $failed = $this->run_(SyncRun::STATUS_FAILED, 120, ['error' => 'HTTP 502']);
        $stalled = $this->run_(SyncRun::STATUS_RUNNING, 90);
        $running = $this->run_(SyncRun::STATUS_RUNNING, 2);

        $this->signedInAs('mika@lezwatchtv.com')->post($this->adminUrl('clear'))
            ->assertRedirect($this->adminUrl())
            ->assertSessionHas('admin.status', 'Cleared 3 runs.');

        $this->assertEqualsCanonicalizing(
            [$newestSuccess->id, $running->id],
            SyncRun::pluck('id')->all(),
        );
        $this->assertModelMissing($oldSuccess);
        $this->assertModelMissing($failed);
        $this->assertModelMissing($stalled);

        Log::shouldHaveReceived('info')->with('Admin cleared the sync log', [
            'by' => 'mika@lezwatchtv.com',
            'cleared' => 3,
        ]);

        // The card still has something to show.
        $this->signedInAs()->get($this->adminUrl())->assertOk()->assertSee('2,266 shows');
    }

    public function test_clear_with_nothing_to_clear(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, 60);

        $this->signedInAs()->post($this->adminUrl('clear'))
            ->assertRedirect($this->adminUrl())
            ->assertSessionHas('admin.status', 'Cleared 0 runs.');
        $this->assertSame(1, SyncRun::count());
    }

    public function test_clear_with_no_success_clears_every_finished_run(): void
    {
        $this->run_(SyncRun::STATUS_FAILED, 60);
        $this->run_(SyncRun::STATUS_FAILED, 30);

        $this->signedInAs()->post($this->adminUrl('clear'))
            ->assertSessionHas('admin.status', 'Cleared 2 runs.');
        $this->assertSame(0, SyncRun::count());
    }

    public function test_dialog_posts_with_csrf_and_counts_what_goes(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, 300);
        $this->run_(SyncRun::STATUS_FAILED, 120);
        $this->run_(SyncRun::STATUS_FAILED, 60);

        $response = $this->signedInAs()->get($this->adminUrl())->assertOk();

        $html = $response->getContent();
        $form = substr($html, strpos($html, 'id="clear-log"'));
        $this->assertStringContainsString('action="'.url($this->adminUrl('clear')).'"', $form);
        $this->assertStringContainsString('name="_token"', $form);
        $response->assertSee('This deletes 2 runs');
        $response->assertSee('data-bs-target="#clear-log"', false);
    }

    public function test_clear_button_is_disabled_when_nothing_would_go(): void
    {
        $this->run_(SyncRun::STATUS_SUCCEEDED, 60);

        $this->signedInAs()->get($this->adminUrl())
            ->assertOk()
            ->assertSee('data-bs-target="#clear-log" disabled', false);
    }

    public function test_header_links_open_in_a_new_tab(): void
    {
        $response = $this->signedInAs()->get($this->adminUrl())->assertOk();

        foreach ([url('/'), 'https://lezwatchtv.com'] as $href) {
            $response->assertSee('href="'.$href.'" target="_blank" rel="noopener noreferrer"', false);
        }
        $response->assertSeeInOrder(['PWA', '(opens in a new tab)', 'LWTV', '(opens in a new tab)']);
        $response->assertSee('bi-box-arrow-up-right', false);
    }

    public function test_header_links_show_on_the_login_page_too(): void
    {
        $this->get($this->adminUrl('login'))
            ->assertOk()
            ->assertSee('href="https://lezwatchtv.com" target="_blank" rel="noopener noreferrer"', false);
    }
}
