<?php

use Illuminate\Support\Facades\Schedule;

// Refresh the local copy of the LezWatch.TV catalogue.
Schedule::command('lwtv:sync --trigger=schedule')->cron(config('lwtv.schedule'))->withoutOverlapping(30);
