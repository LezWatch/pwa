<?php

use Illuminate\Support\Facades\Schedule;

// Refresh the local copy of the LezWatch.TV catalogue.
Schedule::command('lwtv:sync --trigger=schedule')->cron(config('lwtv.schedule'))->withoutOverlapping(30);

// Expired rate-limit counters are only dropped when read again, so sweep them.
Schedule::command('ratings:prune-limits')->hourly();
