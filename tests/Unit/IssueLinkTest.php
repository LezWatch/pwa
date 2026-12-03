<?php

namespace Tests\Unit;

use App\Support\IssueLink;
use PHPUnit\Framework\TestCase;

class IssueLinkTest extends TestCase
{
    private function body(string $url): string
    {
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

        return $query['body'];
    }

    public function test_opens_a_new_issue_on_the_repository(): void
    {
        $url = IssueLink::url('https://github.com/LezWatch/pwa', []);

        $this->assertStringStartsWith('https://github.com/LezWatch/pwa/issues/new?', $url);
    }

    public function test_lists_each_context_line_in_the_body(): void
    {
        $body = $this->body(IssueLink::url('https://github.com/LezWatch/pwa', [
            'Version' => '0.0.10',
            'Page' => 'Sync log (admin.dashboard)',
        ]));

        $this->assertStringContainsString("Version: 0.0.10\nPage: Sync log (admin.dashboard)", $body);
    }

    public function test_leaves_out_context_it_does_not_have(): void
    {
        $body = $this->body(IssueLink::url('https://github.com/LezWatch/pwa', [
            'Version' => null,
            'Page' => '',
            'Newest run' => '2026-12-03 18:00 UTC, succeeded',
        ]));

        $this->assertStringNotContainsString('Version', $body);
        $this->assertStringNotContainsString('Page', $body);
        $this->assertStringContainsString('Newest run: 2026-12-03 18:00 UTC, succeeded', $body);
    }

    public function test_a_trailing_slash_on_the_repository_is_fine(): void
    {
        $url = IssueLink::url('https://github.com/LezWatch/pwa/', []);

        $this->assertStringStartsWith('https://github.com/LezWatch/pwa/issues/new?', $url);
    }
}
