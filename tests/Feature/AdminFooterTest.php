<?php

namespace Tests\Feature;

use App\Models\SyncRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\ActsAsAdmin;
use Tests\TestCase;

/** Every admin page ends with a footer naming the running version, from package.json. */
class AdminFooterTest extends TestCase
{
    use ActsAsAdmin, RefreshDatabase;

    private function packageVersion(): string
    {
        return json_decode(file_get_contents(base_path('package.json')), true)['version'];
    }

    public function test_sign_in_and_dashboard_show_the_version(): void
    {
        $version = $this->packageVersion();
        $pages = [
            'login' => $this->get($this->adminUrl('login')),
            'dashboard' => $this->signedInAs()->get($this->adminUrl()),
        ];

        foreach ($pages as $name => $response) {
            $html = $response->assertOk()->getContent();
            $this->assertMatchesRegularExpression('/<footer\b/', $html, "{$name} has no footer.");
            $this->assertStringContainsString("version {$version}", $html, "{$name} doesn't show the version.");
        }
    }

    /** The body of the footer's "Open an issue" link, decoded. */
    private function issueBody(string $html): string
    {
        $this->assertMatchesRegularExpression('#href="(https://github\.com/LezWatch/pwa/issues/new\?[^"]+)"#', $html, 'No issue link.');
        preg_match('#href="(https://github\.com/LezWatch/pwa/issues/new\?[^"]+)"#', $html, $m);
        parse_str((string) parse_url(html_entity_decode($m[1]), PHP_URL_QUERY), $query);

        return $query['body'];
    }

    public function test_every_page_links_to_a_new_issue_with_the_version_and_page(): void
    {
        $version = $this->packageVersion();

        $body = $this->issueBody($this->get($this->adminUrl('login'))->assertOk()->getContent());
        $this->assertStringContainsString("Version: {$version}", $body);
        $this->assertStringContainsString('Page: Sign in (admin.login)', $body);

        $body = $this->issueBody($this->signedInAs()->get($this->adminUrl())->assertOk()->getContent());
        $this->assertStringContainsString('Page: Sync log (admin.dashboard)', $body);
    }

    public function test_dashboard_issue_names_the_newest_run(): void
    {
        SyncRun::create(['trigger' => 'schedule', 'status' => SyncRun::STATUS_SUCCEEDED, 'started_at' => '2026-12-03 12:00:00']);
        SyncRun::create(['trigger' => 'schedule', 'status' => SyncRun::STATUS_FAILED, 'started_at' => '2026-12-03 18:00:00']);

        $body = $this->issueBody($this->signedInAs()->get($this->adminUrl())->assertOk()->getContent());

        $this->assertStringContainsString('Newest run: 2026-12-03 18:00 UTC, failed', $body);
    }

    /** An issue is public: it must never carry the secret admin path or who was signed in. */
    public function test_issue_link_leaks_neither_the_admin_path_nor_the_email(): void
    {
        $html = $this->signedInAs('mika@lezwatchtv.com')->get($this->adminUrl())->assertOk()->getContent();
        $body = $this->issueBody($html);

        $this->assertStringNotContainsString('secret-door', $body);
        $this->assertStringNotContainsString('mika@', $body);
    }

    /** The repo link is an icon alone, so its name has to come from hidden text. */
    public function test_every_page_links_to_the_repository_by_icon(): void
    {
        $pages = [
            'login' => $this->get($this->adminUrl('login')),
            'dashboard' => $this->signedInAs()->get($this->adminUrl()),
        ];

        foreach ($pages as $name => $response) {
            $html = $response->assertOk()->getContent();
            $this->assertMatchesRegularExpression(
                '#<a class="admin-footer-repo" href="https://github\.com/LezWatch/pwa" target="_blank" rel="noopener noreferrer"><i class="bi bi-github" aria-hidden="true"></i><span class="visually-hidden">LezWatch PWA on GitHub \(opens in a new tab\)</span></a>#',
                $html,
                "{$name} has no GitHub link.",
            );
        }
    }

    public function test_footer_omits_the_version_when_unknown(): void
    {
        config(['app.version' => null]);

        $html = $this->get($this->adminUrl('login'))->assertOk()->getContent();

        $this->assertMatchesRegularExpression('/<footer\b/', $html);
        $this->assertStringNotContainsString('version ', $html);
    }
}
