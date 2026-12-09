<header class="navbar bg-1 border-bottom">
	<div class="container admin-main d-flex flex-wrap align-items-center justify-content-between gap-5">
		<span class="navbar-brand d-flex align-items-center gap-4">
			<img src="/icons/lwtv-toaster.svg" width="50" height="50" alt="">
			<strong>{{ config('app.name') }} admin</strong>
		</span>
		<div class="d-flex flex-wrap align-items-center gap-5">
			@if (session('admin.email'))
				<nav aria-label="Admin pages">
					<ul class="nav gap-5">
						<li class="nav-item"><a class="btn-text theme-primary" href="{{ route('admin.dashboard') }}" @if (request()->routeIs('admin.dashboard')) aria-current="page" @endif>Sync log</a></li>
						<li class="nav-item"><a class="btn-text theme-primary" href="{{ route('admin.usage') }}" @if (request()->routeIs('admin.usage')) aria-current="page" @endif>Usage</a></li>
					</ul>
				</nav>
			@endif
			<nav aria-label="Other sites">
				<ul class="nav gap-5">
					<li class="nav-item"><a class="btn-text theme-primary" href="{{ url('/') }}" target="_blank" rel="noopener noreferrer">PWA <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i><span class="visually-hidden"> (opens in a new tab)</span></a></li>
					<li class="nav-item"><a class="btn-text theme-primary" href="https://lezwatchtv.com" target="_blank" rel="noopener noreferrer">LWTV <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i><span class="visually-hidden"> (opens in a new tab)</span></a></li>
				</ul>
			</nav>
			@if (session('admin.email'))
				<form class="d-flex flex-wrap align-items-center gap-5 m-0" method="post" action="{{ route('admin.logout') }}">
					@csrf
					<span class="fg-secondary">{{ session('admin.email') }}</span>
					<button type="submit" class="btn-text theme-primary"><i class="bi bi-box-arrow-right" aria-hidden="true"></i> Sign out</button>
				</form>
			@endif
		</div>
	</div>
</header>
