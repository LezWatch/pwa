@extends('admin.layout')

@section('title', 'Sync log')

@section('content')
    <h1>Sync log</h1>

    @if (session('admin.status'))
        <p class="alert theme-success" role="status"><i class="bi bi-check-circle" aria-hidden="true"></i> {{ session('admin.status') }}</p>
    @endif
    @if (session('admin.error'))
        <p class="alert theme-danger" role="alert"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> {{ session('admin.error') }}</p>
    @endif

    <div class="row gx-5 gy-5 my-5">
        <div class="md:col-6">
            <div class="card bg-1">
                <div class="card-body">
                    <strong>Last success</strong>
                    <div>
                        @if ($lastSuccess)
                            <time datetime="{{ $lastSuccess->started_at->toIso8601String() }}">{{ $lastSuccess->started_at->diffForHumans() }}</time>,
                            {{ number_format($lastSuccess->total) }} shows
                        @else
                            <span class="fg-secondary">None yet</span>
                        @endif
                    </div>
                </div>
            </div>
        </div>
        <div class="md:col-6">
            <div class="card bg-1">
                <div class="card-body">
                    <strong>Last failure</strong>
                    <div>
                        @if ($lastFailure)
                            <time datetime="{{ $lastFailure->started_at->toIso8601String() }}">{{ $lastFailure->started_at->diffForHumans() }}</time>
                            @if ($lastFailure->isStalled())
                                (stalled)
                            @endif
                        @else
                            <span class="fg-secondary">None</span>
                        @endif
                    </div>
                </div>
            </div>
        </div>
    </div>

    <div class="d-flex flex-wrap align-items-center gap-5 my-5">
        <form class="m-0" method="post" action="{{ route('admin.sync') }}">
            @csrf
            <button type="submit" class="btn-solid theme-primary"><i class="bi bi-arrow-repeat" aria-hidden="true"></i> Sync now</button>
        </form>
        <button type="button" class="btn-outline theme-danger" data-bs-toggle="dialog" data-bs-target="#clear-log" @disabled($clearable === 0)><i class="bi bi-trash" aria-hidden="true"></i> Clear log</button>
        @if ($failedOnly)
            <a href="{{ route('admin.dashboard') }}">Show all runs</a>
        @else
            <a href="{{ route('admin.dashboard', ['failed' => 1]) }}">Show failed and stalled only</a>
        @endif
    </div>

    @if ($runs->isEmpty())
        <p class="fg-secondary">{{ $failedOnly ? 'No failed or stalled syncs.' : 'No syncs recorded yet.' }}</p>
    @else
        <div class="table-responsive">
            <table class="table">
                <thead>
                    <tr>
                        <th scope="col">Started (UTC)</th>
                        <th scope="col">Trigger</th>
                        <th scope="col">Status</th>
                        <th scope="col" class="text-end">Shows</th>
                        <th scope="col" class="text-end">Added</th>
                        <th scope="col" class="text-end">Updated</th>
                        <th scope="col" class="text-end">Removed</th>
                        <th scope="col">Error</th>
                    </tr>
                </thead>
                <tbody>
                    @foreach ($runs as $run)
                        @php($status = $run->isStalled() ? 'stalled' : $run->status)
                        @php($theme = match ($status) { 'succeeded' => 'theme-success', 'failed' => 'theme-danger', default => 'theme-warning' })
                        <tr>
                            <td class="text-nowrap"><time datetime="{{ $run->started_at->toIso8601String() }}">{{ $run->started_at->format('Y-m-d H:i') }}</time></td>
                            <td>{{ ucfirst($run->trigger) }}</td>
                            <td><span class="badge badge-subtle {{ $theme }}" data-status="{{ $status }}"@if ($run->catalogue_version !== null) title="catalogue {{ $run->catalogue_version }} · availability {{ $run->availability_version ?? '—' }}"@endif>{{ ucfirst($status) }}</span></td>
                            <td class="text-end font-tabular-nums">{{ $run->total === null ? '—' : number_format($run->total) }}</td>
                            <td class="text-end font-tabular-nums">{{ $run->added === null ? '—' : number_format($run->added) }}</td>
                            <td class="text-end font-tabular-nums">{{ $run->updated === null ? '—' : number_format($run->updated) }}</td>
                            <td class="text-end font-tabular-nums">{{ $run->removed === null ? '—' : number_format($run->removed) }}</td>
                            <td class="text-break">{{ $run->error }}</td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
        </div>
    @endif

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
@endsection
