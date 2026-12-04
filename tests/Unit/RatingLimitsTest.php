<?php

namespace Tests\Unit;

use App\Ratings\Limits;
use App\Ratings\RatingsException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class RatingLimitsTest extends TestCase
{
    use RefreshDatabase;

    public function test_limit_throws_after_the_allowance(): void
    {
        $limits = new Limits;
        for ($i = 0; $i < 3; $i++) {
            $limits->hit('enroll', '203.0.113.9', 3);
        }

        try {
            $limits->hit('enroll', '203.0.113.9', 3);
            $this->fail('The fourth hit should throw.');
        } catch (RatingsException $e) {
            $this->assertSame('too_many_requests', $e->errorCode);
            $this->assertSame(429, $e->status);
            $this->assertGreaterThanOrEqual(1, $e->retryAfter);
            $this->assertLessThanOrEqual(3600, $e->retryAfter);
        }
    }

    public function test_no_raw_subject_reaches_the_store(): void
    {
        (new Limits)->hit('enroll', '203.0.113.9', 30);

        $rows = DB::table('ratings_limits')->get();
        $this->assertNotEmpty($rows);
        foreach ($rows as $row) {
            $this->assertStringNotContainsString('203.0.113.9', $row->key);
            $this->assertStringNotContainsString('203.0.113.9', (string) $row->value);
        }
    }

    public function test_buckets_are_independent(): void
    {
        $limits = new Limits;
        $limits->hit('enroll', '203.0.113.9', 1);
        $limits->hit('delete', '203.0.113.9', 1);
        $this->addToAssertionCount(1);

        $this->expectException(RatingsException::class);
        $limits->hit('enroll', '203.0.113.9', 1);
    }

    public function test_clear_resets_only_that_subject_and_bucket(): void
    {
        $limits = new Limits;
        $limits->hit('votes_per_key', 'key-a', 1);
        $limits->hit('votes_per_key', 'key-b', 1);
        $limits->hit('delete', 'key-a', 1);

        $limits->clear('votes_per_key', 'key-a');

        $limits->hit('votes_per_key', 'key-a', 1);
        foreach ([['votes_per_key', 'key-b'], ['delete', 'key-a']] as [$bucket, $subject]) {
            try {
                $limits->hit($bucket, $subject, 1);
                $this->fail("{$bucket} for {$subject} should still be counted.");
            } catch (RatingsException $e) {
                $this->assertSame(429, $e->status);
            }
        }
    }
}
