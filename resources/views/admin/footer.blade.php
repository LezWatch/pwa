@php
    // Issues are public: name the page by its title and route name, never by its URL,
    // which holds the secret admin path. The signed-in email stays out too.
    $page = trim($__env->yieldContent('title'));
    $routeName = request()->route()?->getName();
    $run = $newestRun ?? null;
    $issueUrl = \App\Support\IssueLink::url(config('app.repository'), [
        'Version' => config('app.version'),
        'Page' => $page === '' ? $routeName : ($routeName ? "{$page} ({$routeName})" : $page),
        'Newest run' => $run ? $run->started_at->format('Y-m-d H:i').' UTC, '.($run->isStalled() ? 'stalled' : $run->status) : null,
    ]);
@endphp
<footer class="admin-footer">
	<div class="container admin-main py-6 d-flex flex-wrap align-items-center justify-content-between gap-5">
		<div>
			<p class="fw-semibold m-0">Something wrong on this page?</p>
			<p class="m-0">The issue opens with this page's details already filled in.</p>
		</div>
		<div class="d-flex flex-wrap align-items-center gap-5">
			<p class="m-0">
				{{ config('app.name') }} admin
				@if (config('app.version'))
					· version {{ config('app.version') }}
				@endif
			</p>
			<a class="admin-footer-issue" href="{{ $issueUrl }}" target="_blank" rel="noopener noreferrer"><i class="bi bi-exclamation-circle" aria-hidden="true"></i> Open an issue<span class="visually-hidden"> on GitHub (opens in a new tab)</span></a>
			<a class="admin-footer-repo" href="{{ config('app.repository') }}" target="_blank" rel="noopener noreferrer"><i class="bi bi-github" aria-hidden="true"></i><span class="visually-hidden">LezWatch PWA on GitHub (opens in a new tab)</span></a>
		</div>
	</div>
</footer>
