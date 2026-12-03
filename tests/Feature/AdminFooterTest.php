<?php

namespace Tests\Feature;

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

    public function test_footer_omits_the_version_when_unknown(): void
    {
        config(['app.version' => null]);

        $html = $this->get($this->adminUrl('login'))->assertOk()->getContent();

        $this->assertMatchesRegularExpression('/<footer\b/', $html);
        $this->assertStringNotContainsString('version ', $html);
    }
}
