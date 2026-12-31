@extends('admin.layout')

@section('title', 'Usage')

@php
    use App\Admin\UsageReport;
    use App\Usage\UsageInput;

    $pct = fn (int $part, int $of) => ($p = UsageReport::percent($part, $of)) === null ? '—' : $p.'%';
    $featureNames = [
        'filters' => 'Filters or sort',
        'show' => 'Show page',
        'watched' => 'Marked watched',
        'rated' => 'Rated',
        'backup' => 'Exported a backup',
        'help' => 'Help',
        'search' => 'Searched',
        'tonight' => 'Used This week',
    ];
@endphp

@section('content')
    <div class="mb-6">
        <h1 class="mb-1">Usage</h1>
        <p class="fg-secondary m-0">
            Anonymous counts, of phones that send counts. "Send anonymous usage counts" is off until someone turns it on in Settings,
            so these are trends among those phones, not the app's whole audience. Weeks start on Monday, UTC.
        </p>
    </div>

    <section class="mb-6" aria-labelledby="weeks-title">
        <h2 class="fs-4 mb-2" id="weeks-title">The last {{ UsageReport::WEEKS }} weeks</h2>
        <p class="fg-secondary">
            Active phones are the phones that pinged that week. A week's features arrive with the next week's pings,
            and only from phones that pinged both weeks, so the newest week shows none yet.
        </p>
        <div class="table-responsive">
            <table class="table m-0" data-table="weeks">
                <thead>
                    <tr>
                        <th scope="col">Week of</th>
                        <th scope="col" class="text-end">Active phones</th>
                        <th scope="col" class="text-end">Installed</th>
                        <th scope="col">Versions</th>
                        @foreach (UsageInput::FEATURES as $feature)
                            <th scope="col" class="text-end">{{ $featureNames[$feature] }}</th>
                        @endforeach
                    </tr>
                </thead>
                <tbody>
                    @foreach ($report->weeks as $week)
                        <tr data-week="{{ $week['week'] }}">
                            <td class="text-nowrap font-tabular-nums">{{ $week['week'] }}</td>
                            <td class="text-end font-tabular-nums" data-active>{{ number_format($week['active']) }}</td>
                            <td class="text-end font-tabular-nums" data-installed>{{ $pct($week['installed'], $week['active']) }}</td>
                            <td>
                                @forelse ($week['versions'] as $version => $count)
                                    <span class="text-nowrap"><code>{{ $version }}</code> {{ number_format($count) }}</span>@if (! $loop->last), @endif
                                @empty
                                    —
                                @endforelse
                            </td>
                            @foreach (UsageInput::FEATURES as $feature)
                                <td class="text-end font-tabular-nums" data-feature="{{ $feature }}">{{ $pct($week['features'][$feature], $week['active']) }}</td>
                            @endforeach
                        </tr>
                    @endforeach
                </tbody>
            </table>
        </div>
    </section>

    <section aria-labelledby="errors-title">
        <h2 class="fs-4 mb-2" id="errors-title">Errors, the last {{ UsageReport::DAYS }} days</h2>
        <p class="fg-secondary">
            Phones that hit an error count it, by kind, at most once a day. No messages or stack traces are sent.
            Daily totals are deleted after 180 days. An error that stops the app loading at all can't count itself:
            look for a drop in a version's active phones too.
        </p>
        @if ($report->errors === [])
            <p class="fg-secondary">No errors counted in the last {{ UsageReport::DAYS }} days.</p>
        @else
            <div class="table-responsive">
                <table class="table m-0" data-table="errors">
                    <thead>
                        <tr>
                            <th scope="col">Day (UTC)</th>
                            <th scope="col">Version</th>
                            @foreach (UsageInput::KINDS as $kind)
                                <th scope="col" class="text-end">{{ ucfirst($kind) }}</th>
                            @endforeach
                        </tr>
                    </thead>
                    <tbody>
                        @foreach ($report->errors as $row)
                            <tr data-day="{{ $row['day'] }}" data-version="{{ $row['version'] }}">
                                <td class="text-nowrap font-tabular-nums">{{ $row['day'] }}</td>
                                <td><code>{{ $row['version'] }}</code></td>
                                @foreach (UsageInput::KINDS as $kind)
                                    <td class="text-end font-tabular-nums" data-kind="{{ $kind }}">{{ number_format($row['kinds'][$kind]) }}</td>
                                @endforeach
                            </tr>
                        @endforeach
                    </tbody>
                </table>
            </div>
        @endif
    </section>
@endsection
