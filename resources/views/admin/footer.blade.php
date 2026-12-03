<footer class="border-top bg-1">
	<div class="container admin-main py-5">
		<p class="fg-secondary small m-0">
			{{ config('app.name') }} admin
			@if (config('app.version'))
				· version {{ config('app.version') }}
			@endif
		</p>
	</div>
</footer>
