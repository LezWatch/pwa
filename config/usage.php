<?php

return [

    /*
    | Anonymous usage and error counts (#171). The limits are per hour and per
    | address (an IPv6 address counts as its /64), named with the same keyed
    | hash as the ratings limits. Clamped to at least 1, like config/ratings.php.
    */

    'limits' => [
        'ping_per_ip' => max(1, (int) env('USAGE_PING_PER_IP', 10)),
        'errors_per_ip' => max(1, (int) env('USAGE_ERRORS_PER_IP', 10)),
    ],

    // Days the daily error totals are kept. Weekly totals are kept indefinitely.
    'keep_error_days' => max(1, (int) env('USAGE_KEEP_ERROR_DAYS', 180)),

];
