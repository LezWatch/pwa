<?php

namespace Tests\Unit;

use App\Support\AppVersion;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class AppVersionTest extends TestCase
{
    private string $file;

    protected function setUp(): void
    {
        parent::setUp();
        $this->file = sys_get_temp_dir().'/lwtv-version-'.bin2hex(random_bytes(6)).'.json';
    }

    protected function tearDown(): void
    {
        @unlink($this->file);
        parent::tearDown();
    }

    public function test_reads_the_version(): void
    {
        file_put_contents($this->file, '{"name":"lwtv-pwa","version":"1.2.3"}');

        $this->assertSame('1.2.3', AppVersion::fromPackageJson($this->file));
    }

    public function test_a_missing_file_has_no_version(): void
    {
        $this->assertNull(AppVersion::fromPackageJson($this->file));
    }

    /** @return array<string, array{string}> */
    public static function unreadable(): array
    {
        return [
            'invalid JSON' => ['{"version":'],
            'no version' => ['{"name":"lwtv-pwa"}'],
            'empty version' => ['{"version":""}'],
            'number version' => ['{"version":10}'],
            'a list' => ['["1.2.3"]'],
        ];
    }

    #[DataProvider('unreadable')]
    public function test_an_unreadable_version_is_null(string $json): void
    {
        file_put_contents($this->file, $json);

        $this->assertNull(AppVersion::fromPackageJson($this->file));
    }
}
