<?php

namespace Tests\Unit;

use App\Catalogue\AppCatalogueContract;
use Closure;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Holds the sample files in tests/Fixtures/app/ to docs/api/app-catalogue-v1.md.
 *
 * The broken-sample cases prove each rule actually fires, so a passing run
 * means the samples follow the contract, not that the checker is asleep.
 */
class AppCatalogueContractTest extends TestCase
{
    /** @return array<string, mixed> */
    private static function sample(string $name): array
    {
        $path = dirname(__DIR__)."/Fixtures/app/{$name}.json";

        return json_decode((string) file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
    }

    public function test_catalogue_sample_follows_the_contract(): void
    {
        $this->assertSame([], AppCatalogueContract::catalogueViolations(self::sample('catalogue')));
    }

    public function test_availability_sample_follows_the_contract(): void
    {
        $this->assertSame([], AppCatalogueContract::availabilityViolations(
            self::sample('availability'),
            self::sample('catalogue'),
        ));
    }

    /** @return array<string, array{Closure(array<string, mixed>): array<string, mixed>, string}> */
    public static function brokenCatalogues(): array
    {
        return [
            'old schema version' => [fn ($d) => [...$d, 'schema_version' => '1'], 'schema_version'],
            'local time' => [fn ($d) => [...$d, 'generated_at' => '2026-11-23T18:00:00-05:00'], 'generated_at'],
            'missing dictionary' => [function ($d) {
                unset($d['terms']['genres']);

                return $d;
            }, 'terms.genres'],
            'unsorted shows' => [function ($d) {
                $d['shows'] = array_reverse($d['shows']);

                return $d;
            }, 'must be sorted by id'],
            'missing field' => [function ($d) {
                unset($d['shows'][0]['tmdb_id']);

                return $d;
            }, 'shows[0].tmdb_id: missing'],
            'empty string for missing' => [fn ($d) => self::setShow($d, 'slug', ''), 'missing values are null'],
            'draft trigger spelling' => [fn ($d) => self::setShow($d, 'trigger', 'medium'), 'shows[0].trigger'],
            'unknown star' => [fn ($d) => self::setShow($d, 'star', 'black'), 'shows[0].star'],
            'unrounded score' => [fn ($d) => self::setShow($d, 'lwtv_score', 84.4), 'shows[0].lwtv_score'],
            'viewer score out of range' => [fn ($d) => self::setShow($d, 'viewer_score', 7), 'shows[0].viewer_score'],
            'unknown trope id' => [fn ($d) => self::setShow($d, 'tropes', [999]), 'shows[0].tropes'],
            'term id as string' => [fn ($d) => self::setShow($d, 'genres', ['301']), 'shows[0].genres'],
            'queer_death without the trope' => [fn ($d) => self::setShow($d, 'queer_death', true), 'shows[0].queer_death'],
            'similar to a missing show' => [fn ($d) => self::setShow($d, 'similar', [12345]), 'shows[0].similar'],
            'similar to itself' => [fn ($d) => self::setShow($d, 'similar', [90001]), 'lists the show itself'],
            'year_end before year_start' => [fn ($d) => self::setShow($d, 'year_end', 2001), 'is before year_start'],
            'encoded entity' => [fn ($d) => self::setShow($d, 'title', 'Lantern&#8217;s Years'), 'HTML entity'],
            'unused term' => [function ($d) {
                $d['terms']['genres']['399'] = ['slug' => 'western', 'name' => 'Western'];

                return $d;
            }, 'terms.genres.399: no show uses it'],
            'html in text' => [fn ($d) => self::setShow($d, 'title', '<em>Lantern</em>'), 'has HTML'],
            'we_love as a number' => [fn ($d) => self::setShow($d, 'we_love', 1), 'shows[0].we_love: must be true or false'],
            'we_love null' => [fn ($d) => self::setShow($d, 'we_love', null), 'shows[0].we_love: must be true or false'],
            'zero seasons' => [fn ($d) => self::setShow($d, 'seasons', 0), 'shows[0].seasons: must be a positive integer'],
            'negative seasons' => [fn ($d) => self::setShow($d, 'seasons', -2), 'shows[0].seasons'],
            'seasons as a string' => [fn ($d) => self::setShow($d, 'seasons', '3'), 'shows[0].seasons'],
            'fractional seasons' => [fn ($d) => self::setShow($d, 'seasons', 2.5), 'shows[0].seasons'],
            'no seasons' => [function ($d) {
                unset($d['shows'][0]['seasons']);

                return $d;
            }, 'shows[0].seasons: missing'],
            'no we_love' => [function ($d) {
                unset($d['shows'][0]['we_love']);

                return $d;
            }, 'shows[0].we_love: missing'],
            'added in local time' => [fn ($d) => self::setShow($d, 'added', '2024-03-18T10:02:11-04:00'), 'shows[0].added: must be an ISO 8601 time in UTC'],
            'added as a date only' => [fn ($d) => self::setShow($d, 'added', '2024-03-18'), 'shows[0].added'],
            'added as WordPress post_date_gmt' => [fn ($d) => self::setShow($d, 'added', '2024-03-18 14:02:11'), 'shows[0].added'],
            'added as a timestamp' => [fn ($d) => self::setShow($d, 'added', 1710770531), 'shows[0].added'],
            'added as false' => [fn ($d) => self::setShow($d, 'added', false), 'shows[0].added'],
        ];
    }

    /**
     * WordPress doesn't send `added` yet (lwtv-underscores#828), so a catalogue
     * without it must still sync.
     */
    public function test_catalogue_without_the_pending_fields_follows_the_contract(): void
    {
        $catalogue = self::sample('catalogue');
        foreach ($catalogue['shows'] as $i => $show) {
            foreach (array_keys(AppCatalogueContract::PENDING_SHOW_FIELDS) as $field) {
                unset($catalogue['shows'][$i][$field]);
            }
        }

        $this->assertSame([], AppCatalogueContract::catalogueViolations($catalogue));
    }

    public function test_added_may_be_null_or_carry_fractional_seconds(): void
    {
        foreach ([null, '2024-03-18T14:02:11Z', '2024-03-18T14:02:11.250Z', '2024-03-18T14:02:11+00:00'] as $added) {
            $catalogue = self::setShow(self::sample('catalogue'), 'added', $added);

            $this->assertSame([], AppCatalogueContract::catalogueViolations($catalogue), json_encode($added));
        }
    }

    public function test_every_pending_field_is_a_show_field(): void
    {
        foreach (array_keys(AppCatalogueContract::PENDING_SHOW_FIELDS) as $field) {
            $this->assertContains($field, AppCatalogueContract::SHOW_FIELDS);
        }
    }

    public function test_seasons_may_be_null_and_we_love_false(): void
    {
        $catalogue = self::setShow(self::setShow(self::sample('catalogue'), 'seasons', null), 'we_love', false);

        $this->assertSame([], AppCatalogueContract::catalogueViolations($catalogue));
    }

    /** @param Closure(array<string, mixed>): array<string, mixed> $break */
    #[DataProvider('brokenCatalogues')]
    public function test_broken_catalogue_is_caught(Closure $break, string $expected): void
    {
        $violations = AppCatalogueContract::catalogueViolations($break(self::sample('catalogue')));

        $this->assertNotEmpty($violations);
        $this->assertStringContainsString($expected, implode("\n", $violations));
    }

    /** @return array<string, array{Closure(array<string, mixed>): array<string, mixed>, string}> */
    public static function brokenAvailability(): array
    {
        return [
            'no attribution' => [function ($d) {
                unset($d['attribution']);

                return $d;
            }, 'attribution'],
            'provider maps to unknown service' => [function ($d) {
                $d['providers']['8']['service'] = 'netflicks';

                return $d;
            }, 'providers.8.service'],
            'region lists unknown service' => [function ($d) {
                $d['regions']['GB']['services'][] = 'itvx';

                return $d;
            }, 'regions.GB.services'],
            'lowercase region code' => [function ($d) {
                $d['regions']['us'] = $d['regions']['US'];

                return $d;
            }, 'regions.us'],
            'unknown offer type' => [function ($d) {
                $d['shows']['90001']['US']['subscription'] = [1899];

                return $d;
            }, 'shows.90001.US.subscription'],
            'empty offer type' => [function ($d) {
                $d['shows']['90001']['US']['free'] = [];

                return $d;
            }, 'leave empty types out'],
            'unknown provider' => [function ($d) {
                $d['shows']['90001']['US']['flatrate'] = [4242];

                return $d;
            }, 'shows.90001.US.flatrate'],
            'region not in regions' => [function ($d) {
                $d['shows']['90001']['CA'] = ['flatrate' => [8]];

                return $d;
            }, 'shows.90001.CA'],
            'show not in catalogue' => [function ($d) {
                $d['shows']['12345'] = ['US' => ['flatrate' => [8]]];

                return $d;
            }, 'shows.12345'],
        ];
    }

    /** @param Closure(array<string, mixed>): array<string, mixed> $break */
    #[DataProvider('brokenAvailability')]
    public function test_broken_availability_is_caught(Closure $break, string $expected): void
    {
        $violations = AppCatalogueContract::availabilityViolations(
            $break(self::sample('availability')),
            self::sample('catalogue'),
        );

        $this->assertNotEmpty($violations);
        $this->assertStringContainsString($expected, implode("\n", $violations));
    }

    /**
     * @param  array<string, mixed>  $catalogue
     * @return array<string, mixed>
     */
    private static function setShow(array $catalogue, string $field, mixed $value): array
    {
        $catalogue['shows'][0][$field] = $value;

        return $catalogue;
    }
}
