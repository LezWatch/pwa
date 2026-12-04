<?php

return [

    /*
    | Anonymous ratings service. Every limit is per hour and can be changed
    | from the environment without a deploy.
    */

    // Leading zero bits the proof of work must have.
    'pow_bits' => (int) env('RATINGS_POW_BITS', 18),

    // Seconds a challenge stays valid.
    'challenge_ttl' => (int) env('RATINGS_CHALLENGE_TTL', 600),

    // Seconds a signed request's timestamp may differ from the server's clock.
    'window' => (int) env('RATINGS_WINDOW', 600),

    'limits' => [
        'challenge_per_ip' => (int) env('RATINGS_CHALLENGE_PER_IP', 60),
        'enroll_per_ip' => (int) env('RATINGS_ENROLL_PER_IP', 30),
        'delete_per_ip' => (int) env('RATINGS_DELETE_PER_IP', 30),
        'votes_per_key' => (int) env('RATINGS_VOTES_PER_KEY', 120),
        'votes_per_ip' => (int) env('RATINGS_VOTES_PER_IP', 1200),
    ],

];
