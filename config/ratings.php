<?php

return [

    /*
    | Anonymous ratings service. Every limit is per hour and can be changed
    | from the environment. The container entrypoint runs config:cache, so a
    | change needs a container restart. Values are clamped to at least 1 so an
    | empty or garbled setting cannot switch the puzzle or a limit off.
    */

    // Leading zero bits the proof of work must have.
    'pow_bits' => max(1, (int) env('RATINGS_POW_BITS', 18)),

    // Seconds a challenge stays valid.
    'challenge_ttl' => max(1, (int) env('RATINGS_CHALLENGE_TTL', 600)),

    // Seconds a signed request's timestamp may differ from the server's clock.
    'window' => max(1, (int) env('RATINGS_WINDOW', 600)),

    'limits' => [
        'challenge_per_ip' => max(1, (int) env('RATINGS_CHALLENGE_PER_IP', 60)),
        'enroll_per_ip' => max(1, (int) env('RATINGS_ENROLL_PER_IP', 30)),
        'delete_per_ip' => max(1, (int) env('RATINGS_DELETE_PER_IP', 30)),
        'votes_per_key' => max(1, (int) env('RATINGS_VOTES_PER_KEY', 120)),
        'votes_per_ip' => max(1, (int) env('RATINGS_VOTES_PER_IP', 1200)),
    ],

];
