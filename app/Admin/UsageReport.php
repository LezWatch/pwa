<?php

namespace App\Admin;

use App\Usage\UsageCounts;
use App\Usage\UsageInput;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * What the staff usage page shows (#171): the last 12 weeks of pings and the last 14
 * days of error kinds. Only phones that turned on "Send anonymous usage counts" send
 * anything, so every figure is "of phones that send counts".
 */
final class UsageReport
{
    public const WEEKS = 12;

    public const DAYS = 14;

    /**
     * @param  list<array{week: string, active: int, installed: int, versions: array<string, int>, features: array<string, int>}>  $weeks  newest first
     * @param  list<array{day: string, version: string, kinds: array<string, int>}>  $errors  newest day first, then by version
     */
    private function __construct(
        public readonly array $weeks,
        public readonly array $errors,
    ) {}

    public static function now(): self
    {
        $now = CarbonImmutable::now('UTC');

        return new self(self::weeks($now), self::errors($now));
    }

    /** A share of `$of` as a whole percentage, or null when there is nothing to share. */
    public static function percent(int $part, int $of): ?int
    {
        return $of > 0 ? (int) round($part * 100 / $of) : null;
    }

    private static function weeks(CarbonImmutable $now): array
    {
        $mondays = [];
        $monday = CarbonImmutable::parse(UsageCounts::weekOf($now), 'UTC');
        for ($i = 0; $i < self::WEEKS; $i++) {
            $mondays[] = $monday->subWeeks($i)->toDateString();
        }

        $rows = DB::table('usage_weekly')
            ->where('week', '>=', end($mondays))
            ->get(['week', 'dimension', 'value', 'count']);

        $weeks = [];
        foreach ($mondays as $week) {
            $weeks[$week] = [
                'week' => $week,
                'active' => 0,
                'installed' => 0,
                'versions' => [],
                'features' => array_fill_keys(UsageInput::FEATURES, 0),
            ];
        }

        foreach ($rows as $row) {
            $week = self::date($row->week);
            if (! isset($weeks[$week])) {
                continue;
            }
            $count = (int) $row->count;
            if ($row->dimension === 'version') {
                $weeks[$week]['versions'][$row->value] = $count;
            } elseif ($row->dimension === 'installed' && $row->value === 'true') {
                $weeks[$week]['installed'] = $count;
            } elseif ($row->dimension === 'feature' && isset($weeks[$week]['features'][$row->value])) {
                $weeks[$week]['features'][$row->value] = $count;
            }
        }

        return array_values(array_map(function (array $week) {
            uksort($week['versions'], fn ($a, $b) => version_compare((string) $b, (string) $a));
            $week['active'] = array_sum($week['versions']);

            return $week;
        }, $weeks));
    }

    private static function errors(CarbonImmutable $now): array
    {
        $since = $now->subDays(self::DAYS - 1)->toDateString();

        $rows = DB::table('usage_errors_daily')
            ->where('day', '>=', $since)
            ->get(['day', 'version', 'kind', 'count']);

        $grouped = [];
        foreach ($rows as $row) {
            $day = self::date($row->day);
            $key = $day.' '.$row->version;
            $grouped[$key] ??= ['day' => $day, 'version' => $row->version, 'kinds' => array_fill_keys(UsageInput::KINDS, 0)];
            if (isset($grouped[$key]['kinds'][$row->kind])) {
                $grouped[$key]['kinds'][$row->kind] = (int) $row->count;
            }
        }

        $errors = array_values($grouped);
        usort($errors, fn ($a, $b) => ($b['day'] <=> $a['day']) ?: version_compare($b['version'], $a['version']));

        return $errors;
    }

    /** A date column as Y-m-d, whatever the driver returns for it. */
    private static function date(string $value): string
    {
        return substr($value, 0, 10);
    }
}
