<?php

return [

    /*
     * Base URL of the LezWatch.TV WordPress site the catalogue is read from.
     * Production: https://lezwatchtv.com. Local development: https://lwtv.local.
     */
    'api_url' => rtrim((string) env('LWTV_API_URL', 'https://lezwatchtv.com'), '/'),

    /*
     * Verify the API's TLS certificate. Only turn this off locally, where the
     * Local site uses a self-signed certificate.
     */
    'verify_tls' => filter_var(env('LWTV_API_VERIFY_TLS', true), FILTER_VALIDATE_BOOL),

    /*
     * HTTP timeout in seconds for catalogue requests.
     */
    'timeout' => (int) env('LWTV_API_TIMEOUT', 30),

    /*
     * Pauses in milliseconds between retries of a failed catalogue request.
     * One entry per retry, so [2000, 10000] means three tries in all. Only
     * a connection failure, a 5xx or a 429 is retried; any other error fails
     * straight away.
     */
    'retry_delays' => [2000, 10000],

    /*
     * The largest fraction of shows one sync may remove. A catalogue that is
     * empty, or shrinks by more than this, is refused and the last good copy
     * stays; `lwtv:sync --force` accepts it once.
     */
    'max_shrink' => 0.10,

    /*
     * When the scheduler runs `lwtv:sync`, as a cron expression in UTC. The
     * admin dashboard reads it to say when the next sync is due.
     */
    'schedule' => '0 */6 * * *',

];
