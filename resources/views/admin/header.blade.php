<header class="bar">
	<img src="/icons/icon-maskable-512.png" width="50px" />
	<strong>{{ config('app.name') }} admin</strong>
	@if (session('admin.email'))
		<form method="post" action="{{ route('admin.logout') }}">
			@csrf
			<span class="muted">{{ session('admin.email') }}</span>
			<button type="submit" class="btn btn-quiet">Sign out</button>
		</form>
	@endif
</header>
