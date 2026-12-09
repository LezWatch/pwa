<?php

namespace App\Http\Controllers\Ratings;

use App\Http\Controllers\Controller;
use App\Models\Rating;
use App\Models\RatingKey;
use App\Models\Show;
use App\Ratings\Limits;
use App\Ratings\RatingInput;
use App\Ratings\RatingsException;
use App\Ratings\Signature;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Signed votes: one current vote per key and show. Nothing here logs; failures
 * are RatingsExceptions, which render themselves and are never reported.
 */
class RatingController extends Controller
{
    public function __construct(private readonly Limits $limits) {}

    /**
     * Order: IP limit, shape, key, signature, window, key limit, show, then compare and write.
     * The window comes before the key limit, so a replayed old vote cannot use up the key's allowance.
     */
    public function store(Request $request): JsonResponse
    {
        $this->limits->hit('votes_per_ip', (string) $request->ip(), (int) config('ratings.limits.votes_per_ip'));

        $input = RatingInput::fromRequest($request, [
            'showId' => 'show_id',
            'stars' => 'stars',
            'timestamp' => 'timestamp',
            'publicKey' => 'key',
            'signature' => 'signature',
        ]);
        [$showId, $stars, $timestamp, $publicKey] = [$input['showId'], $input['stars'], $input['timestamp'], $input['publicKey']];

        $keyId = RatingKey::query()->where('public_key', $publicKey)->value('id');
        if ($keyId === null) {
            throw new RatingsException('unknown_key', 401);
        }

        if (! Signature::verify($publicKey, "lwtv-rating:v1:{$showId}:{$stars}:{$timestamp}", $input['signature'])) {
            throw new RatingsException('invalid_signature', 401);
        }

        if (abs($timestamp - now()->timestamp) > (int) config('ratings.window')) {
            throw new RatingsException('clock_skew', 409);
        }

        // Counted only now: bad signatures and replayed old votes cannot burn the key's allowance.
        $this->limits->hit('votes_per_key', $publicKey, (int) config('ratings.limits.votes_per_key'));

        if (! Show::query()->whereKey($showId)->exists()) {
            throw new RatingsException('unknown_show', 422);
        }

        return response()->json($this->record((int) $keyId, $showId, $stars, $timestamp));
    }

    /**
     * Withdraws this key's vote for one show, as un-marking a show as watched does.
     * Order: IP limit, shape, key, signature, window, key limit, then write.
     *
     * The row stays, with no stars and the withdrawal's timestamp, so the "newer wins"
     * rule turns an older vote replayed inside the window into stale_timestamp rather
     * than a vote back from the dead. A later vote replaces it as usual. There is no
     * show check: a show gone from the catalogue can still have a vote to take back.
     * A key with no vote for the show gets the same marker, which also beats a vote
     * signed earlier that has yet to arrive.
     */
    public function withdraw(Request $request): JsonResponse
    {
        $this->limits->hit('votes_per_ip', (string) $request->ip(), (int) config('ratings.limits.votes_per_ip'));

        $input = RatingInput::fromRequest($request, [
            'showId' => 'show_id',
            'timestamp' => 'timestamp',
            'publicKey' => 'key',
            'signature' => 'signature',
        ]);
        [$showId, $timestamp, $publicKey] = [$input['showId'], $input['timestamp'], $input['publicKey']];

        $keyId = RatingKey::query()->where('public_key', $publicKey)->value('id');
        if ($keyId === null) {
            throw new RatingsException('unknown_key', 401);
        }

        if (! Signature::verify($publicKey, "lwtv-withdraw:v1:{$showId}:{$timestamp}", $input['signature'])) {
            throw new RatingsException('invalid_signature', 401);
        }

        if (abs($timestamp - now()->timestamp) > (int) config('ratings.window')) {
            throw new RatingsException('clock_skew', 409);
        }

        $this->limits->hit('votes_per_key', $publicKey, (int) config('ratings.limits.votes_per_key'));

        return response()->json($this->record((int) $keyId, $showId, null, $timestamp));
    }

    /**
     * "Delete my data": the key and every vote it signed, in one transaction.
     * Order: IP limit, shape, signature, window, then delete.
     *
     * The signature is checked against the key in the request, enrolled or not,
     * and a key that is unknown or already gone gets the same 200, so a retry
     * after a lost response succeeds. A real delete: no soft-delete, no audit row.
     */
    public function destroy(Request $request): JsonResponse
    {
        $this->limits->hit('delete_per_ip', (string) $request->ip(), (int) config('ratings.limits.delete_per_ip'));

        $input = RatingInput::fromRequest($request, [
            'publicKey' => 'key',
            'timestamp' => 'timestamp',
            'signature' => 'signature',
        ]);
        [$publicKey, $timestamp] = [$input['publicKey'], $input['timestamp']];

        if (! Signature::verify($publicKey, "lwtv-delete:v1:{$publicKey}:{$timestamp}", $input['signature'])) {
            throw new RatingsException('invalid_signature', 401);
        }

        if (abs($timestamp - now()->timestamp) > (int) config('ratings.window')) {
            throw new RatingsException('clock_skew', 409);
        }

        // The first statement is a write, never a read: in a DEFERRED WAL transaction a read
        // opens a snapshot, and a commit by another connection before the first write makes
        // SQLite refuse the upgrade at once (busy_timeout doesn't wait it out).
        // The votes go explicitly, not by the cascade: foreign keys can be off (DB_FOREIGN_KEYS).
        DB::transaction(function () use ($publicKey) {
            Rating::query()
                ->whereIn('rating_key_id', RatingKey::query()->select('id')->where('public_key', $publicKey))
                ->delete();
            RatingKey::query()->where('public_key', $publicKey)->delete();
        });

        // The counter is keyed by a hash the server could recompute from the key, so it goes too.
        // A vote that looked the key up before this commit may still write that counter
        // afterwards; the hourly prune removes it within about 2 h.
        $this->limits->clear('votes_per_key', $publicKey);

        return response()->json(['deleted' => true]);
    }

    /**
     * Write first, then read, in one transaction. A guarded update takes a newer
     * vote; insertOrIgnore takes a first one, so two racing first votes never
     * raise a unique violation. Only if neither wrote is the stored row read, to
     * tell an exact resend from a stale vote. Null stars is a withdrawal, answered
     * with `withdrawn` where a vote gets `saved`.
     *
     * @return array<string, bool>
     */
    private function record(int $keyId, int $showId, ?int $stars, int $timestamp): array
    {
        $done = $stars === null ? 'withdrawn' : 'saved';

        // updated_at keeps the day only, as enrolled_at does (#132). signed_at stays to the
        // second: the "newer than" rule needs it.
        $today = now()->startOfDay();

        return DB::transaction(function () use ($keyId, $showId, $stars, $timestamp, $done, $today) {
            $where = ['rating_key_id' => $keyId, 'show_id' => $showId];

            $updated = Rating::query()->where($where)->where('signed_at', '<', $timestamp)
                ->update(['stars' => $stars, 'signed_at' => $timestamp, 'updated_at' => $today]);

            // store() read the key id before this transaction, so a delete may have landed
            // since. The update above holds SQLite's write lock, so no delete can land
            // after this check: a gone key is unknown_key, not a foreign-key failure.
            if (! RatingKey::query()->whereKey($keyId)->exists()) {
                throw new RatingsException('unknown_key', 401);
            }

            $inserted = $updated === 0 && Rating::query()->insertOrIgnore($where + [
                'stars' => $stars,
                'signed_at' => $timestamp,
                'updated_at' => $today,
            ]) > 0;

            if ($updated > 0 || $inserted) {
                return [$done => true];
            }

            $stored = Rating::query()->where($where)->first(['stars', 'signed_at']);
            if ($stored->signed_at === $timestamp && $stored->stars === $stars) {
                return [$done => true, 'duplicate' => true];
            }

            throw new RatingsException('stale_timestamp', 409);
        });
    }
}
