<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PruneRatingLimitsTest extends TestCase
{
    use RefreshDatabase;

    public function test_prunes_only_expired_rows(): void
    {
        $now = now()->timestamp;
        DB::table('ratings_limits')->insert([
            ['key' => 'old', 'value' => 'i:1;', 'expiration' => $now - 10],
            ['key' => 'live', 'value' => 'i:1;', 'expiration' => $now + 600],
        ]);

        $this->artisan('ratings:prune-limits')->assertSuccessful();

        $this->assertSame(['live'], DB::table('ratings_limits')->pluck('key')->all());
    }
}
