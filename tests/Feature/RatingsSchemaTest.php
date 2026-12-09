<?php

namespace Tests\Feature;

use App\Models\Rating;
use App\Models\RatingKey;
use App\Models\Show;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class RatingsSchemaTest extends TestCase
{
    use RefreshDatabase;

    private function key(string $public = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'): RatingKey
    {
        return RatingKey::create(['public_key' => $public, 'enrolled_at' => now()]);
    }

    private function vote(RatingKey $key, int $showId, int $stars = 4): Rating
    {
        return Rating::create([
            'rating_key_id' => $key->id,
            'show_id' => $showId,
            'stars' => $stars,
            'signed_at' => 1780000000,
            'updated_at' => now(),
        ]);
    }

    public function test_one_vote_per_key_and_show(): void
    {
        $key = $this->key();
        $this->vote($key, 7);

        $this->expectException(UniqueConstraintViolationException::class);
        $this->vote($key, 7, 2);
    }

    public function test_deleting_a_key_deletes_its_votes(): void
    {
        $key = $this->key();
        $this->vote($key, 7);
        $this->vote($key, 8);

        $key->delete();

        $this->assertSame(0, Rating::count());
    }

    public function test_votes_survive_a_show_leaving_the_catalogue(): void
    {
        Show::create([
            'id' => 90001,
            'title' => 'The Lantern Years',
            'slug' => 'the-lantern-years',
            'url' => 'https://lezwatchtv.com/show/the-lantern-years/',
            'on_air' => false,
        ]);
        $this->vote($this->key(), 90001);

        Show::find(90001)->delete();

        $this->assertSame(1, Rating::where('show_id', 90001)->count());
    }

    public function test_migration_rounds_stored_times_to_the_day(): void
    {
        $keyId = RatingKey::query()->insertGetId(['public_key' => 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'enrolled_at' => '2026-12-04 21:14:09']);
        Rating::query()->insert(['rating_key_id' => $keyId, 'show_id' => 7, 'stars' => 4, 'signed_at' => 1780000000, 'updated_at' => '2026-12-05 03:59:58']);

        $migration = require database_path('migrations/2026_12_09_000001_round_rating_times_to_the_day.php');
        $migration->up();

        $this->assertSame('2026-12-04 00:00:00', DB::table('rating_keys')->value('enrolled_at'));
        $this->assertSame('2026-12-05 00:00:00', DB::table('ratings')->value('updated_at'));
        $this->assertSame(1780000000, Rating::query()->value('signed_at'));
    }

    public function test_tables_hold_nothing_else(): void
    {
        $this->assertEqualsCanonicalizing(
            ['id', 'public_key', 'enrolled_at'],
            Schema::getColumnListing('rating_keys'),
        );
        $this->assertEqualsCanonicalizing(
            ['rating_key_id', 'show_id', 'stars', 'signed_at', 'updated_at'],
            Schema::getColumnListing('ratings'),
        );
    }

    public function test_foreign_keys_are_enforced(): void
    {
        $this->assertTrue((bool) config('database.connections.sqlite.foreign_key_constraints'));
        $this->assertSame(1, (int) DB::select('PRAGMA foreign_keys')[0]->foreign_keys);
    }

    public function test_key_has_many_ratings_and_config_defaults(): void
    {
        $key = $this->key();
        $this->vote($key, 7);

        $this->assertCount(1, $key->ratings);
        $this->assertSame(18, config('ratings.pow_bits'));
        $this->assertSame(600, config('ratings.challenge_ttl'));
        $this->assertSame(600, config('ratings.window'));
        $this->assertSame(60, config('ratings.limits.challenge_per_ip'));
        $this->assertSame(30, config('ratings.limits.enroll_per_ip'));
        $this->assertSame(30, config('ratings.limits.delete_per_ip'));
        $this->assertSame(120, config('ratings.limits.votes_per_key'));
        $this->assertSame(1200, config('ratings.limits.votes_per_ip'));
    }
}
