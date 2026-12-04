<?php

namespace App\Ratings;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A ratings API failure, rendered as {"error": code}. ShouldntReport keeps
 * the exception handler from logging it: failures are returned, never logged.
 */
class RatingsException extends RuntimeException implements ShouldntReport
{
    public function __construct(
        public readonly string $errorCode,
        public readonly int $status,
        public readonly ?int $retryAfter = null,
    ) {
        parent::__construct($errorCode);
    }

    public function render(): JsonResponse
    {
        $headers = $this->retryAfter === null ? [] : ['Retry-After' => (string) $this->retryAfter];

        return new JsonResponse(['error' => $this->errorCode], $this->status, $headers);
    }
}
