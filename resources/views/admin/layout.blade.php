<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <title>@yield( 'title' ) · {{ config('app.name') }} admin</title>
    <style>@include( 'admin.styles' )</style>
</head>
<body>
    @include( 'admin.header' )
    <main>
        @yield( 'content' )
    </main>
</body>
</html>
