<?php

namespace App\Catalogue;

use App\Models\SyncRun;

/**
 * The one-line result of a successful sync, for the command and the admin.
 */
final class RunSummary
{
    public static function for(SyncRun $run): string
    {
        $text = sprintf(
            'Synced %d shows (%d added, %d updated, %d removed)',
            $run->total, $run->added, $run->updated, $run->removed,
        );

        if ($run->catalogue_changed === false) {
            $text .= '; catalogue unchanged';
        }
        if ($run->availability_changed === false) {
            $text .= '; availability unchanged';
        }
        if ($run->availability_dropped > 0) {
            $text .= "; {$run->availability_dropped} availability shows dropped";
        }

        return $text.'.';
    }
}
