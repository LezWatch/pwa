@extends('admin.layout')

@section('title', 'Sync log')

@php
    $utc = fn ($time) => $time->copy()->utc()->format('Y-m-d H:i').' UTC';
    $ago = fn ($time) => '<time datetime="'.e($time->toIso8601String()).'">'.e($time->diffForHumans()).'</time>';
    $next = $health->nextSync ? 'Next scheduled sync '.$health->nextSync->format('H:i').' UTC.' : '';
@endphp

@section('content')
    <div class="d-flex flex-wrap align-items-end justify-content-between gap-5 mb-6">
        <div>
            <h1 class="mb-1">Sync log</h1>
            <p class="fg-secondary m-0">Copies the catalogue and availability from lezwatchtv.com on a schedule.</p>
        </div>
        <form class="m-0" method="post" action="{{ route('admin.sync') }}">
            @csrf
            <button type="submit" class="btn-solid theme-primary"><i class="bi bi-arrow-repeat" aria-hidden="true"></i> Sync now</button>
        </form>
    </div>

    @if (session('admin.status'))
        <p class="alert theme-success" role="status"><i class="bi bi-check-circle" aria-hidden="true"></i> {{ session('admin.status') }}</p>
    @endif
    @if (session('admin.error'))
        <p class="alert theme-danger" role="alert"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> {{ session('admin.error') }}</p>
    @endif

    {{-- The status box: one sentence on whether the app is serving good data. --}}
    <section class="sync-health sync-health-{{ $health->state }}" data-health="{{ $health->state }}" aria-labelledby="health-title">
        @switch($health->state)
            @case('healthy')
                <span class="sync-health-icon" aria-hidden="true"><i class="bi bi-check-lg"></i></span>
                <div>
                    <h2 class="sync-health-title" id="health-title">All good. The app has the latest catalogue.</h2>
                    <p class="m-0">
                        Last checked {!! $ago($health->latest->started_at) !!}, {{ number_format($health->latest->total ?? 0) }} shows.
                        @if ($health->lastChange)
                            Last change {{ $utc($health->lastChange->started_at) }}.
                        @endif
                        {{ $next }}
                    </p>
                </div>
                @break
            @case('failing')
                <span class="sync-health-icon" aria-hidden="true"><i class="bi bi-exclamation-lg"></i></span>
                <div>
                    <h2 class="sync-health-title" id="health-title">Needs a look. Serving the last good copy.</h2>
                    <p class="m-0">The newest sync, {!! $ago($health->latest->started_at) !!}, failed: {{ $health->latest->error }}</p>
                    <p class="m-0">
                        @if ($health->lastSuccess)
                            Last success {!! $ago($health->lastSuccess->started_at) !!}, {{ number_format($health->lastSuccess->total ?? 0) }} shows.
                        @else
                            No sync has succeeded yet.
                        @endif
                        {{ $next }}
                    </p>
                    @if ($health->latest->isForceable())
                        <p class="mt-3 mb-0">Every scheduled sync will be refused the same way. If the drop is real, accept it once here, or run <code>php artisan lwtv:sync --force</code> on the server.</p>
                        <button type="button" class="btn-outline theme-danger mt-3" data-bs-toggle="dialog" data-bs-target="#force-sync"><i class="bi bi-shield-exclamation" aria-hidden="true"></i> Accept the drop once…</button>
                    @endif
                </div>
                @break
            @case('stalled')
                <span class="sync-health-icon" aria-hidden="true"><i class="bi bi-hourglass-split"></i></span>
                <div>
                    <h2 class="sync-health-title" id="health-title">The newest sync stalled.</h2>
                    <p class="m-0">It started {!! $ago($health->latest->started_at) !!} and never finished; the scheduler may have restarted mid-run. Sync now to try again. {{ $next }}</p>
                </div>
                @break
            @default
                <span class="sync-health-icon" aria-hidden="true"><i class="bi bi-cloud-download"></i></span>
                <div>
                    <h2 class="sync-health-title" id="health-title">No syncs yet.</h2>
                    <p class="m-0">The app has no catalogue to serve until the first sync. Sync now, or wait for the schedule. {{ $next }}</p>
                </div>
        @endswitch
        @if ($health->running)
            <p class="sync-health-running m-0" role="status"><i class="bi bi-arrow-repeat" aria-hidden="true"></i> A sync is running now.</p>
        @endif
    </section>

    {{-- What phones are being served right now. --}}
    <div class="sync-tiles my-6">
        <div class="sync-tile">
            <span class="sync-tile-label">Shows the app serves</span>
            <span class="sync-tile-value">{{ number_format($health->shows) }}</span>
            <span class="sync-tile-meta">From lezwatchtv.com</span>
        </div>
        @foreach (['Catalogue' => $health->catalogue, 'Availability' => $health->availability] as $label => $snapshot)
            <div class="sync-tile">
                <span class="sync-tile-label">{{ $label }} updated</span>
                @if ($snapshot)
                    <span class="sync-tile-value">{{ $snapshot->synced_at->diffForHumans(short: true) }}</span>
                    <span class="sync-tile-meta">{{ $utc($snapshot->synced_at) }} · version <code>{{ $snapshot->data_version }}</code></span>
                @else
                    <span class="sync-tile-value">None yet</span>
                    <span class="sync-tile-meta">Nothing stored</span>
                @endif
            </div>
        @endforeach
        <div class="sync-tile">
            <span class="sync-tile-label">Last 7 days</span>
            @if ($health->week->isEmpty())
                <span class="sync-tile-value">No runs</span>
            @else
                <span class="sync-strip" aria-hidden="true">
                    @foreach ($health->week as $run)
                        <span class="sync-strip-bar is-{{ $run->displayStatus() }}" title="{{ $utc($run->started_at) }}, {{ $run->displayStatus() }}"></span>
                    @endforeach
                </span>
            @endif
            <span class="sync-tile-meta">{{ $health->weekSummary() }}</span>
        </div>
    </div>

    <section aria-labelledby="log-title">
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-5 mb-4">
            <h2 class="fs-4 m-0" id="log-title">Runs</h2>
            <div class="d-flex flex-wrap align-items-center gap-5">
                <nav class="sync-filter" aria-label="Filter runs">
                    <a href="{{ route('admin.dashboard') }}" @if (! $failedOnly) aria-current="page" @endif>All runs</a>
                    <a href="{{ route('admin.dashboard', ['failed' => 1]) }}" @if ($failedOnly) aria-current="page" @endif>Failed and stalled</a>
                </nav>
                <button type="button" class="btn-text theme-danger" data-bs-toggle="dialog" data-bs-target="#clear-log" @disabled($clearable === 0)><i class="bi bi-trash" aria-hidden="true"></i> Clear log…</button>
            </div>
        </div>

        @if ($runs->isEmpty())
            <p class="fg-secondary">{{ $failedOnly ? 'No failed or stalled syncs.' : 'No syncs recorded yet.' }}</p>
        @else
            <div class="table-responsive sync-log">
                <table class="table m-0">
                    <thead>
                        <tr>
                            <th scope="col">Started (UTC)</th>
                            <th scope="col">Trigger</th>
                            <th scope="col">Result</th>
                            <th scope="col">What happened</th>
                            <th scope="col" class="text-end">Took</th>
                            <th scope="col" class="text-end">Shows</th>
                            <th scope="col" class="text-end">Added · updated · removed</th>
                        </tr>
                    </thead>
                    <tbody>
                        @foreach ($runs as $run)
                            @php($status = $run->displayStatus())
                            @php($theme = match ($status) { 'succeeded' => 'theme-success', 'failed' => 'theme-danger', default => 'theme-warning' })
                            <tr @class(['sync-log-failed' => $status === 'failed'])>
                                <td class="text-nowrap font-tabular-nums"><time datetime="{{ $run->started_at->toIso8601String() }}">{{ $run->started_at->format('Y-m-d H:i') }}</time></td>
                                <td>{{ ucfirst($run->trigger) }}</td>
                                <td><span class="badge badge-subtle {{ $theme }}" data-status="{{ $status }}"@if ($run->catalogue_version !== null) title="catalogue {{ $run->catalogue_version }} · availability {{ $run->availability_version ?? '—' }}"@endif>{{ ucfirst($status) }}</span></td>
                                <td class="text-break">
                                    {{ $run->outcome() }}
                                    @if ($run->error)
                                        <span @class(['sync-log-error', 'is-only' => $run->outcome() === null])>{{ $run->error }}</span>
                                    @endif
                                </td>
                                <td class="text-end text-nowrap font-tabular-nums fg-secondary">{{ $run->took() ?? '—' }}</td>
                                <td class="text-end font-tabular-nums">{{ $run->total === null ? '—' : number_format($run->total) }}</td>
                                <td class="text-end text-nowrap font-tabular-nums fg-secondary">
                                    @if ($run->added === null)
                                        —
                                    @else
                                        {{ number_format($run->added) }} · {{ number_format($run->updated) }} · {{ number_format($run->removed) }}
                                    @endif
                                </td>
                            </tr>
                        @endforeach
                    </tbody>
                </table>
            </div>
        @endif
    </section>

    {{-- Bootstrap 6's dialog, a native <dialog>; admin.ts's data API opens it. --}}
    <dialog class="dialog" id="clear-log" aria-labelledby="clear-log-title">
        <div class="dialog-header">
            <h2 class="dialog-title fs-5" id="clear-log-title">Clear the sync log?</h2>
            <button type="button" class="btn-close" data-bs-dismiss="dialog" aria-label="Close"></button>
        </div>
        <div class="dialog-body">
            <p>This deletes {{ number_format($clearable) }} {{ Str::plural('run', $clearable) }} and can't be undone.</p>
            <p class="mb-0">The newest successful run stays, so "Last success" isn't emptied. So do runs still in progress.</p>
        </div>
        <form class="dialog-footer m-0" method="post" action="{{ route('admin.clear') }}">
            @csrf
            <button type="button" class="btn-text" data-bs-dismiss="dialog">Cancel</button>
            <button type="submit" class="btn-solid theme-danger"><i class="bi bi-trash" aria-hidden="true"></i> Clear log</button>
        </form>
    </dialog>

    @if ($health->state === 'failing' && $health->latest->isForceable())
        <dialog class="dialog" id="force-sync" aria-labelledby="force-sync-title">
            <div class="dialog-header">
                <h2 class="dialog-title fs-5" id="force-sync-title">Accept the drop once?</h2>
                <button type="button" class="btn-close" data-bs-dismiss="dialog" aria-label="Close"></button>
            </div>
            <div class="dialog-body">
                <p>{{ $health->latest->refusal() }}</p>
                <p>This syncs now and skips the shrink guard for this one run, so the app will serve what lezwatchtv.com sends, smaller or not. Later syncs are guarded again.</p>
                <p class="mb-0">Only do this if you know the drop is real, such as shows removed on purpose.</p>
            </div>
            <form class="dialog-footer m-0" method="post" action="{{ route('admin.force') }}">
                @csrf
                <button type="button" class="btn-text" data-bs-dismiss="dialog">Cancel</button>
                <button type="submit" class="btn-solid theme-danger"><i class="bi bi-shield-exclamation" aria-hidden="true"></i> Accept and sync</button>
            </form>
        </dialog>
    @endif
@endsection
