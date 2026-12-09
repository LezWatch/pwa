<?php

namespace App\Http\Controllers\Usage;

use App\Http\Controllers\Controller;
use App\Ratings\Limits;
use App\Usage\UsageCounts;
use App\Usage\UsageInput;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Anonymous usage and error counts (#171). The phone decides whether it has been counted;
 * the server only adds to totals. Nothing here reads or keeps the address beyond the
 * hashed rate-limit counter, and nothing logs: failures are RatingsExceptions, which
 * render themselves and are never reported.
 */
class UsageController extends Controller
{
    public function __construct(
        private readonly Limits $limits,
        private readonly UsageCounts $counts,
    ) {}

    /** Order: limit, shape, then count. */
    public function ping(Request $request): Response
    {
        $this->limits->hit('usage_per_ip', (string) $request->ip(), (int) config('usage.limits.ping_per_ip'));

        $input = UsageInput::ping($request);
        $this->counts->ping($input['version'], $input['installed'], $input['features']);

        return response()->noContent()->header('Cache-Control', 'no-store');
    }

    /** Order: limit, shape, then count. */
    public function errors(Request $request): Response
    {
        $this->limits->hit('usage_errors_per_ip', (string) $request->ip(), (int) config('usage.limits.errors_per_ip'));

        $input = UsageInput::errors($request);
        $this->counts->errors($input['version'], $input['kinds']);

        return response()->noContent()->header('Cache-Control', 'no-store');
    }
}
