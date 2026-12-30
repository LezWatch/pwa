<?php

namespace Tests\Concerns;

use App\Catalogue\CatalogueSource;
use Throwable;

trait FakesCatalogueSource
{
    /** How many times the fake's availability() was called. */
    protected int $availabilityCalls = 0;

    /**
     * Bind a source that returns the given responses. null means the fixture.
     *
     * @param  array<string, mixed>|Throwable|null  $catalogue
     * @param  array<string, mixed>|Throwable|null  $availability
     */
    protected function fakeSource(array|Throwable|null $catalogue = null, array|Throwable|null $availability = null): void
    {
        $catalogue ??= $this->catalogueFixture();
        $availability ??= $this->availabilityFixture();
        $calls = &$this->availabilityCalls;

        $this->app->instance(CatalogueSource::class, new class($catalogue, $availability, $calls) implements CatalogueSource
        {
            /** @param  array<string, mixed>|Throwable  $catalogue
             *  @param  array<string, mixed>|Throwable  $availability */
            public function __construct(private array|Throwable $catalogue, private array|Throwable $availability, private int &$calls) {}

            public function catalogue(): array
            {
                return $this->give($this->catalogue);
            }

            public function availability(): array
            {
                $this->calls++;

                return $this->give($this->availability);
            }

            private function give(array|Throwable $result): array
            {
                if ($result instanceof Throwable) {
                    throw $result;
                }

                return $result;
            }
        });
    }

    /** @return array<string, mixed> */
    protected function catalogueFixture(): array
    {
        return json_decode(file_get_contents(base_path('tests/Fixtures/app/catalogue.json')), true);
    }

    /** @return array<string, mixed> */
    protected function availabilityFixture(): array
    {
        return json_decode(file_get_contents(base_path('tests/Fixtures/app/availability.json')), true);
    }

    /**
     * The catalogue fixture without the given shows, under a new data_version.
     * Drops them from other shows' `similar`, their terms no other show uses,
     * and their airing entries, so the result still passes the contract.
     *
     * @param  list<int>  $ids
     * @return array<string, mixed>
     */
    protected function catalogueWithout(array $ids, string $version = 'sample-catalogue-2'): array
    {
        $catalogue = $this->catalogueFixture();
        $catalogue['data_version'] = $version;
        $catalogue['shows'] = array_values(array_filter($catalogue['shows'], fn ($show) => ! in_array($show['id'], $ids, true)));
        foreach ($catalogue['shows'] as &$show) {
            $show['similar'] = array_values(array_diff($show['similar'], $ids));
        }
        unset($show);
        $catalogue['airing'] = array_values(array_filter($catalogue['airing'], fn ($entry) => ! in_array($entry['show_id'], $ids, true)));

        foreach (array_keys($catalogue['terms']) as $field) {
            $used = array_unique(array_merge([], ...array_column($catalogue['shows'], $field)));
            $catalogue['terms'][$field] = array_filter(
                $catalogue['terms'][$field],
                fn ($id) => in_array((int) $id, $used, true),
                ARRAY_FILTER_USE_KEY,
            );
        }

        return $catalogue;
    }
}
