<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\ActsAsAdmin;
use Tests\TestCase;

/** The staff usage page (#171): 12 weeks of pings and 14 days of error kinds, in plain tables. */
class AdminUsageTest extends TestCase
{
    use ActsAsAdmin, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // A Wednesday in the week of Monday 2026-12-07.
        $this->travelTo('2026-12-09 12:00:00');
    }

    private function page(): string
    {
        return $this->signedInAs()->get($this->adminUrl('usage'))->assertOk()->getContent();
    }

    /** The text of the cell matching `$selector` in the row matching `$row`. */
    private function cell(string $html, string $row, string $selector): string
    {
        $this->assertSame(1, preg_match('#<tr '.preg_quote($row, '#').'.*?</tr>#s', $html, $m), "no row {$row}");
        $this->assertSame(1, preg_match('#<td[^>]*'.preg_quote($selector, '#').'[^>]*>(.*?)</td>#s', $m[0], $c), "no cell {$selector} in {$row}");

        return trim(strip_tags($c[1]));
    }

    public function test_it_needs_a_staff_sign_in(): void
    {
        $this->get($this->adminUrl('usage'))->assertRedirect($this->adminUrl('login'));
    }

    public function test_an_empty_page_says_so(): void
    {
        $html = $this->page();

        $this->assertStringContainsString('of phones that send counts', $html);
        $this->assertStringContainsString('No errors counted in the last 14 days.', $html);
        $this->assertSame(12, substr_count($html, '<tr data-week='));
        $this->assertSame('0', $this->cell($html, 'data-week="2026-12-07"', 'data-active'));
        $this->assertSame('—', $this->cell($html, 'data-week="2026-12-07"', 'data-installed'));
    }

    public function test_weeks_show_active_phones_installs_versions_and_feature_shares(): void
    {
        DB::table('usage_weekly')->insert([
            ['week' => '2026-11-30', 'dimension' => 'version', 'value' => '0.5.0', 'count' => 30],
            ['week' => '2026-11-30', 'dimension' => 'version', 'value' => '0.4.2', 'count' => 10],
            ['week' => '2026-11-30', 'dimension' => 'installed', 'value' => 'true', 'count' => 10],
            ['week' => '2026-11-30', 'dimension' => 'installed', 'value' => 'false', 'count' => 30],
            ['week' => '2026-11-30', 'dimension' => 'feature', 'value' => 'rated', 'count' => 8],
            ['week' => '2026-11-30', 'dimension' => 'feature', 'value' => 'filters', 'count' => 40],
            ['week' => '2026-12-07', 'dimension' => 'version', 'value' => '0.5.1', 'count' => 5],
            // Older than 12 weeks: not shown.
            ['week' => '2026-09-07', 'dimension' => 'version', 'value' => '0.1.0', 'count' => 99],
        ]);

        $html = $this->page();

        $this->assertSame('40', $this->cell($html, 'data-week="2026-11-30"', 'data-active'));
        $this->assertSame('25%', $this->cell($html, 'data-week="2026-11-30"', 'data-installed'));
        $this->assertSame('20%', $this->cell($html, 'data-week="2026-11-30"', 'data-feature="rated"'));
        $this->assertSame('100%', $this->cell($html, 'data-week="2026-11-30"', 'data-feature="filters"'));
        $this->assertSame('0%', $this->cell($html, 'data-week="2026-11-30"', 'data-feature="help"'));
        $this->assertSame('0%', $this->cell($html, 'data-week="2026-11-30"', 'data-feature="search"'));
        $this->assertStringContainsString('Searched', $html);
        // The `tonight` flag keeps its key; only its label follows the screen's name.
        $this->assertStringContainsString('Used This week', $html);
        $this->assertStringNotContainsString('Used Tonight', $html);
        $this->assertMatchesRegularExpression('#<code>0\.5\.0</code> 30</span>,\s*<span[^>]*><code>0\.4\.2</code> 10#', $html);

        $this->assertSame('5', $this->cell($html, 'data-week="2026-12-07"', 'data-active'));
        $this->assertStringNotContainsString('2026-09-07', $html);
        $this->assertStringNotContainsString('0.1.0', $html);
    }

    public function test_errors_show_the_last_14_days_per_version_and_kind(): void
    {
        DB::table('usage_errors_daily')->insert([
            ['day' => '2026-12-09', 'version' => '0.5.1', 'kind' => 'catalogue', 'count' => 7],
            ['day' => '2026-12-09', 'version' => '0.5.1', 'kind' => 'store', 'count' => 2],
            ['day' => '2026-12-09', 'version' => '0.5.0', 'kind' => 'other', 'count' => 1],
            ['day' => '2026-11-26', 'version' => '0.5.0', 'kind' => 'worker', 'count' => 3],
            // 14 days ago: outside the window.
            ['day' => '2026-11-25', 'version' => '0.4.0', 'kind' => 'rating', 'count' => 9],
        ]);

        $html = $this->page();

        $this->assertSame('7', $this->cell($html, 'data-day="2026-12-09" data-version="0.5.1"', 'data-kind="catalogue"'));
        $this->assertSame('2', $this->cell($html, 'data-day="2026-12-09" data-version="0.5.1"', 'data-kind="store"'));
        $this->assertSame('0', $this->cell($html, 'data-day="2026-12-09" data-version="0.5.1"', 'data-kind="rating"'));
        $this->assertSame('1', $this->cell($html, 'data-day="2026-12-09" data-version="0.5.0"', 'data-kind="other"'));
        $this->assertSame('3', $this->cell($html, 'data-day="2026-11-26" data-version="0.5.0"', 'data-kind="worker"'));
        $this->assertStringNotContainsString('2026-11-25', $html);

        // Newest day first, then the newest version.
        $this->assertLessThan(strpos($html, 'data-version="0.5.0"'), strpos($html, 'data-version="0.5.1"'));
    }

    public function test_the_header_links_both_admin_pages(): void
    {
        $html = $this->page();

        $this->assertStringContainsString('href="'.url($this->adminUrl()).'"', $html);
        $this->assertMatchesRegularExpression('#href="'.preg_quote(url($this->adminUrl('usage')), '#').'"\s+aria-current="page"#', $html);
    }
}
