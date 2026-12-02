<?php

namespace Tests\Unit;

use App\Catalogue\SnapshotBody;
use PHPUnit\Framework\TestCase;

class SnapshotBodyTest extends TestCase
{
    /** @return array<string, mixed> */
    private function fixture(string $name): array
    {
        return json_decode(file_get_contents(__DIR__."/../Fixtures/app/{$name}.json"), true);
    }

    public function test_empty_term_dictionary_stays_an_object(): void
    {
        $catalogue = $this->fixture('catalogue');
        $catalogue['terms']['stations'] = [];

        $json = SnapshotBody::encode(SnapshotBody::CATALOGUE, $catalogue);

        $this->assertStringContainsString('"stations":{}', $json);
        $this->assertStringContainsString('"shows":[', $json);
    }

    public function test_empty_availability_dictionaries_stay_objects(): void
    {
        $availability = $this->fixture('availability');
        $availability['shows'] = [];
        $availability['providers'] = [];

        $json = SnapshotBody::encode(SnapshotBody::AVAILABILITY, $availability);

        $this->assertStringContainsString('"shows":{}', $json);
        $this->assertStringContainsString('"providers":{}', $json);
    }

    public function test_unicode_and_slashes_unescaped(): void
    {
        $catalogue = $this->fixture('catalogue');
        $catalogue['shows'][0]['title'] = 'Mädchen’s 🌈';

        $json = SnapshotBody::encode(SnapshotBody::CATALOGUE, $catalogue);

        $this->assertStringContainsString('"Mädchen’s 🌈"', $json);
        $this->assertStringContainsString('"https://lezwatchtv.com/show/', $json);
    }

    public function test_whole_float_keeps_its_fraction(): void
    {
        $catalogue = $this->fixture('catalogue');
        $catalogue['shows'][0]['viewer_score'] = 4.0;

        $this->assertStringContainsString('"viewer_score":4.0', SnapshotBody::encode(SnapshotBody::CATALOGUE, $catalogue));
    }

    public function test_round_trip_matches_the_fixture(): void
    {
        $catalogue = $this->fixture('catalogue');

        $this->assertSame($catalogue, json_decode(SnapshotBody::encode(SnapshotBody::CATALOGUE, $catalogue), true));
    }
}
