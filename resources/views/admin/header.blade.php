<header class="navbar bg-1 border-bottom">
	<div class="container admin-main d-flex flex-wrap align-items-center justify-content-between gap-5">
		<span class="navbar-brand d-flex align-items-center gap-4">
			<img src="/icons/icon-maskable-512.png" width="50" height="50" alt="">
			<strong>{{ config('app.name') }} admin</strong>
		</span>
		@if (session('admin.email'))
			<form class="d-flex flex-wrap align-items-center gap-5 m-0" method="post" action="{{ route('admin.logout') }}">
				@csrf
				<span class="fg-secondary">{{ session('admin.email') }}</span>
				<button type="submit" class="btn-text theme-primary"><i class="bi bi-box-arrow-right" aria-hidden="true"></i> Sign out</button>
			</form>
		@endif
	</div>
</header>
