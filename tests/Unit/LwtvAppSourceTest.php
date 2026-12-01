<?php

namespace Tests\Unit;

use App\Catalogue\CatalogueSource;
use App\Catalogue\CatalogueUnavailable;
use App\Catalogue\LwtvAppSource;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;
use Tests\TestCase;

class LwtvAppSourceTest extends TestCase
{
    private const CATALOGUE = 'https://lwtv.local/wp-json/lwtv/v2/app/catalogue*';

    private const AVAILABILITY = 'https://lwtv.local/wp-json/lwtv/v2/app/availability*';

    protected function setUp(): void
    {
        parent::setUp();
        config(['lwtv.api_url' => 'https://lwtv.local', 'lwtv.retry_delays' => [2000, 10000]]);
        Http::preventStrayRequests();
        Sleep::fake();
    }

    private function fixture(string $name): string
    {
        return file_get_contents(base_path("tests/Fixtures/app/{$name}.json"));
    }

    /** @param callable(): mixed $fetch */
    private function assertUnavailable(callable $fetch, string $contains = ''): void
    {
        try {
            $fetch();
            $this->fail('Expected CatalogueUnavailable.');
        } catch (CatalogueUnavailable $e) {
            $this->assertStringContainsString($contains, $e->getMessage());
        }
    }

    public function test_it_is_the_bound_catalogue_source(): void
    {
        $this->assertInstanceOf(LwtvAppSource::class, app(CatalogueSource::class));
    }

    public function test_fetches_catalogue_with_schema_pin(): void
    {
        Http::fake([self::CATALOGUE => Http::response($this->fixture('catalogue'), 200, ['Content-Type' => 'application/json'])]);

        $catalogue = (new LwtvAppSource)->catalogue();

        $this->assertSame('sample-catalogue-1', $catalogue['data_version']);
        Http::assertSent(fn (Request $request) => $request->url() === 'https://lwtv.local/wp-json/lwtv/v2/app/catalogue?schema=1');
    }

    public function test_fetches_availability_with_schema_pin(): void
    {
        Http::fake([self::AVAILABILITY => Http::response($this->fixture('availability'), 200)]);

        $availability = (new LwtvAppSource)->availability();

        $this->assertSame('sample-availability-1', $availability['data_version']);
        Http::assertSent(fn (Request $request) => $request->url() === 'https://lwtv.local/wp-json/lwtv/v2/app/availability?schema=1');
    }

    public function test_html_page_is_unavailable(): void
    {
        Http::fake([self::CATALOGUE => Http::response('<html><body>Down for maintenance</body></html>', 200)]);

        $this->assertUnavailable(fn () => (new LwtvAppSource)->catalogue(), 'did not return a JSON object');
    }

    public function test_json_list_is_unavailable(): void
    {
        foreach (['[]', '[1,2]', '"text"', 'null'] as $body) {
            Http::fake([self::CATALOGUE => Http::response($body, 200)]);

            $this->assertUnavailable(fn () => (new LwtvAppSource)->catalogue(), 'did not return a JSON object');
        }
    }

    public function test_404_is_not_retried(): void
    {
        Http::fake([self::AVAILABILITY => Http::response('gone', 404)]);

        $this->assertUnavailable(fn () => (new LwtvAppSource)->availability(), 'HTTP 404');
        Http::assertSentCount(1);
        Sleep::assertNeverSlept();
    }

    public function test_500_is_retried_with_backoff(): void
    {
        Http::fake([self::CATALOGUE => Http::response('oops', 500)]);

        $this->assertUnavailable(fn () => (new LwtvAppSource)->catalogue(), 'HTTP 500');
        Http::assertSentCount(3);
        Sleep::assertSequence([Sleep::for(2000)->milliseconds(), Sleep::for(10000)->milliseconds()]);
    }

    public function test_429_is_retried_and_can_succeed(): void
    {
        Http::fakeSequence(self::CATALOGUE)
            ->push('slow down', 429)
            ->push($this->fixture('catalogue'), 200);

        $this->assertSame('sample-catalogue-1', (new LwtvAppSource)->catalogue()['data_version']);
        Http::assertSentCount(2);
    }

    public function test_connection_failure_is_unavailable(): void
    {
        Http::fake([self::CATALOGUE => fn () => throw new ConnectionException('timed out')]);

        $this->assertUnavailable(fn () => (new LwtvAppSource)->catalogue(), 'Could not reach');
    }
}
