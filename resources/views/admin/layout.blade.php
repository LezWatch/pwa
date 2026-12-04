<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <title>@yield( 'title' ) · {{ config('app.name') }} admin</title>
    <link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16.png">
    <link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png">
    <link rel="icon" type="image/svg+xml" href="/icons/lwtv-toaster.svg">
    {{-- Bootstrap, its icons and the brand fonts, all built into /build/. Never the PWA's bundle. --}}
    @vite( 'resources/js/admin/admin.ts' )
</head>
<body class="d-flex flex-column min-vh-100">
    @include( 'admin.header' )
    <main class="container admin-main py-7 flex-grow-1">
        @yield( 'content' )
    </main>
    @include( 'admin.footer' )
</body>
</html>
