<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

class SyncRun extends Model
{
    public const STATUS_RUNNING = 'running';

    public const STATUS_SUCCEEDED = 'succeeded';

    public const STATUS_FAILED = 'failed';

    /** A run still marked running after this long has almost certainly died. */
    public const STALLED_AFTER_MINUTES = 30;

    protected $fillable = [
        'trigger', 'status', 'started_at', 'finished_at',
        'total', 'added', 'updated', 'removed', 'error',
        'catalogue_version', 'availability_version',
        'catalogue_changed', 'availability_changed', 'availability_dropped',
    ];

    protected function casts(): array
    {
        return [
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
            'total' => 'integer',
            'added' => 'integer',
            'updated' => 'integer',
            'removed' => 'integer',
            'catalogue_changed' => 'boolean',
            'availability_changed' => 'boolean',
            'availability_dropped' => 'integer',
        ];
    }

    /** Failed runs, plus running ones that have stalled (their process died). */
    public function scopeFailedOrStalled(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q
            ->where('status', self::STATUS_FAILED)
            ->orWhere(fn (Builder $q) => $q
                ->where('status', self::STATUS_RUNNING)
                ->where('started_at', '<', now()->subMinutes(self::STALLED_AFTER_MINUTES))));
    }

    /**
     * What "Clear log" deletes: everything but the newest success, which the
     * "Last success" card reads, and runs still in progress. A live sync
     * updates its own row when it ends; deleted, its result would be lost.
     * Stalled runs go: the sync lock expires long before a run counts as
     * stalled, so nothing is still writing to them.
     */
    public function scopeClearable(Builder $query): Builder
    {
        $newestSuccess = self::query()
            ->where('status', self::STATUS_SUCCEEDED)
            ->orderByDesc('started_at')
            ->orderByDesc('id')
            ->value('id');

        return $query
            ->when($newestSuccess !== null, fn (Builder $q) => $q->whereKeyNot($newestSuccess))
            ->where(fn (Builder $q) => $q
                ->where('status', '!=', self::STATUS_RUNNING)
                ->orWhere('started_at', '<', now()->subMinutes(self::STALLED_AFTER_MINUTES)));
    }

    public function isStalled(): bool
    {
        return $this->status === self::STATUS_RUNNING
            && $this->started_at->lt(now()->subMinutes(self::STALLED_AFTER_MINUTES));
    }

    /** The status to show: succeeded, failed, running or stalled. */
    public function displayStatus(): string
    {
        return $this->isStalled() ? 'stalled' : $this->status;
    }

    /**
     * A refusal that `lwtv:sync --force` would accept: a catalogue or availability
     * file that shrank too far. CatalogueSync says so in the error it records.
     */
    public function isForceable(): bool
    {
        return $this->status === self::STATUS_FAILED
            && str_contains((string) $this->error, 'lwtv:sync --force');
    }

    /**
     * What a forceable refusal saw, in words, for the dashboard's force dialog:
     * "The new catalogue has 1,180 shows, down from 2,266." Matches the three
     * refusals CatalogueSync writes; null when this run isn't forceable.
     */
    public function refusal(): ?string
    {
        if (! $this->isForceable()) {
            return null;
        }

        $error = (string) $this->error;
        $n = fn (string $count) => number_format((int) $count);

        if (preg_match('/catalogue has (\d+) shows, down from (\d+)/', $error, $m)) {
            return "The new catalogue has {$n($m[1])} shows, down from {$n($m[2])}.";
        }
        if (preg_match('/availability lists (\d+) shows the catalogue lacks, of (\d+)/', $error, $m)) {
            return "The new availability file lists {$n($m[2])} shows, and {$n($m[1])} of them aren't in the catalogue.";
        }
        if (str_contains($error, 'availability has no shows')) {
            return 'The new availability file has no shows.';
        }

        // A refusal worded some other way: show it as recorded.
        return $error;
    }

    /**
     * What the run did, in a few words, for the dashboard's log. Null for a failure:
     * its badge already says "Failed", and its error says what happened.
     */
    public function outcome(): ?string
    {
        return match ($this->displayStatus()) {
            'running' => 'Running now',
            'stalled' => 'Started, never finished',
            self::STATUS_FAILED => null,
            default => $this->successOutcome(),
        };
    }

    private function successOutcome(): string
    {
        // Runs from before 0.0.5 recorded neither flag.
        if ($this->catalogue_changed === null && $this->availability_changed === null) {
            return 'Synced';
        }

        $text = match (true) {
            $this->catalogue_changed && $this->availability_changed => 'Catalogue and availability changed',
            (bool) $this->catalogue_changed => 'Catalogue changed',
            (bool) $this->availability_changed => 'Availability changed',
            default => 'No change, skipped',
        };

        if ($this->availability_dropped > 0) {
            $text .= ", {$this->availability_dropped} ".Str::plural('show', $this->availability_dropped).' dropped';
        }

        return $text;
    }

    /** How long the run took, such as "11 s" or "2 min 30 s"; null while it runs. */
    public function took(): ?string
    {
        if ($this->finished_at === null) {
            return null;
        }

        $seconds = (int) max(0, $this->started_at->diffInSeconds($this->finished_at));
        if ($seconds < 60) {
            return "{$seconds} s";
        }

        $minutes = intdiv($seconds, 60);
        $rest = $seconds % 60;

        return $rest === 0 ? "{$minutes} min" : "{$minutes} min {$rest} s";
    }
}
