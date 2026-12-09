<?php

namespace App\Http\Controllers\Ratings;

use App\Http\Controllers\Controller;
use App\Models\RatingKey;
use App\Ratings\Limits;
use App\Ratings\Puzzle;
use App\Ratings\RatingInput;
use App\Ratings\RatingsException;
use App\Ratings\Signature;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Anonymous key enrollment behind a proof-of-work puzzle. Nothing here logs:
 * failures are returned as RatingsException, which renders itself and is
 * never reported.
 */
class EnrollController extends Controller
{
    public function __construct(
        private readonly Puzzle $puzzle,
        private readonly Limits $limits,
    ) {}

    public function challenge(Request $request): JsonResponse
    {
        $this->limits->hit('challenge_per_ip', (string) $request->ip(), (int) config('ratings.limits.challenge_per_ip'));

        return response()->json($this->puzzle->issue())->header('Cache-Control', 'no-store');
    }

    /** Order: limit, shape, token, puzzle, signature, then store. */
    public function enroll(Request $request): JsonResponse
    {
        $this->limits->hit('enroll_per_ip', (string) $request->ip(), (int) config('ratings.limits.enroll_per_ip'));

        $input = RatingInput::fromRequest($request, [
            'publicKey' => 'key',
            'token' => 'token',
            'counter' => 'counter',
            'signature' => 'signature',
        ]);

        if (! $this->puzzle->validToken($input['token'])
            || ! $this->puzzle->solves($input['token'], $input['publicKey'], $input['counter'])) {
            throw new RatingsException('bad_challenge', 400);
        }

        if (! Signature::verify($input['publicKey'], "lwtv-enroll:v1:{$input['token']}:{$input['publicKey']}", $input['signature'])) {
            throw new RatingsException('invalid_signature', 401);
        }

        // insertOrIgnore, not a find-then-create, so two racing enrolls of one key make one row.
        // The day only: a time to the second would match this request's line in the host's
        // access log, and so tie the key (and every vote it makes) to an address (#132).
        $inserted = RatingKey::query()->insertOrIgnore([
            'public_key' => $input['publicKey'],
            'enrolled_at' => now()->startOfDay(),
        ]);

        return response()->json(['enrolled' => true], $inserted > 0 ? 201 : 200);
    }
}
