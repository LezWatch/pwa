<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>LezWatch.TV</title>
    <link rel="manifest" href="/manifest.webmanifest">
    <meta name="theme-color" content="#cb3e85">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="LezWatch">
    <meta name="apple-mobile-web-app-status-bar-style" content="default">
    <link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16.png">
    <link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png">
    <link rel="icon" type="image/svg+xml" href="/icons/lwtv-toaster.svg">
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
    @vite('resources/js/app/main.tsx')
</head>
<body>
    <div id="app"></div>
</body>
</html>
