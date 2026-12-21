<?php

namespace App\Ratings;

use App\Models\Rating;

/**
 * Totals per show for LezWatch.TV (#18): vote count, average, the two ends of
 * the scale and the controversial flag. Only current votes count (a withdrawn
 * vote has no stars), and a show below the floor isn't listed at all, so the
 * result never says that a show has a handful of votes.
 *
 * Nothing per key or per vote leaves this class: no key ids, no timestamps.
 */
class Aggregates
{
    /**
     * @return list<array{show_id: int, votes: int, average: float, low: int, high: int, controversial: bool}>
     */
    public static function compute(int $floor, int $controversialPercent): array
    {
        $rows = Rating::query()
            ->whereNotNull('stars')
            ->groupBy('show_id')
            ->havingRaw('COUNT(*) >= ?', [$floor])
            ->orderBy('show_id')
            ->selectRaw('show_id, COUNT(*) AS votes, AVG(stars) AS average')
            ->selectRaw('SUM(CASE WHEN stars <= 2 THEN 1 ELSE 0 END) AS low')
            ->selectRaw('SUM(CASE WHEN stars >= 4 THEN 1 ELSE 0 END) AS high')
            ->toBase()
            ->get();

        return $rows->map(function (object $row) use ($controversialPercent): array {
            $votes = (int) $row->votes;
            $low = (int) $row->low;
            $high = (int) $row->high;

            return [
                'show_id' => (int) $row->show_id,
                'votes' => $votes,
                'average' => round((float) $row->average, 2),
                'low' => $low,
                'high' => $high,
                'controversial' => self::controversial($votes, $low, $high, $controversialPercent),
            ];
        })->values()->all();
    }

    /**
     * Both ends hold at least $percent of the votes. Whole numbers only, so a
     * share like 3 in 10 is exactly 30% with no float rounding at the boundary.
     */
    public static function controversial(int $votes, int $low, int $high, int $percent): bool
    {
        return $votes > 0
            && $low * 100 >= $percent * $votes
            && $high * 100 >= $percent * $votes;
    }
}
