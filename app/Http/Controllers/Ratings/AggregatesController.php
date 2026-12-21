<?php

namespace App\Http\Controllers\Ratings;

use App\Http\Controllers\Controller;
use App\Ratings\Aggregates;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * GET /api/ratings/aggregates (#18): totals per show for LezWatch.TV's weekly
 * ingest. Only a caller with RATINGS_AGGREGATES_SECRET gets anything; a missing
 * or wrong secret, or no secret configured, is a 401 with an empty body.
 * Nothing here logs.
 */
class AggregatesController extends Controller
{
    public function index(Request $request): JsonResponse|Response
    {
        $secret = (string) config('ratings.aggregates_secret');
        $given = (string) $request->bearerToken();

        if ($secret === '' || ! hash_equals($secret, $given)) {
            return response('', 401);
        }

        $floor = (int) config('ratings.aggregates_floor');

        return response()->json([
            'schema_version' => 1,
            'generated_at' => now()->utc()->format('Y-m-d\TH:i:s\Z'),
            'floor' => $floor,
            'shows' => Aggregates::compute($floor, (int) config('ratings.controversial_percent')),
        ], 200, [], JSON_PRESERVE_ZERO_FRACTION); // "average": 5.0, never 5
    }
}
