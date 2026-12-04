<?php

namespace App\Ratings;

use RuntimeException;

/** A ratings API failure. Task 6 adds the JSON rendering. */
class RatingsException extends RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        public readonly int $status,
        public readonly ?int $retryAfter = null,
    ) {
        parent::__construct($errorCode);
    }
}
