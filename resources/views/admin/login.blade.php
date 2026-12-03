@extends('admin.layout')

@section('title', 'Sign in')

@section('content')
    <h1>Sign in</h1>
    @if (session('admin.notice'))
        <p class="alert theme-info" role="status"><i class="bi bi-info-circle" aria-hidden="true"></i> {{ session('admin.notice') }}</p>
    @endif
    <p>Staff only. Sign in with your {{ config('admin.domain') }} Google account.</p>
    <p><a class="btn-solid theme-primary" href="{{ route('admin.google') }}"><i class="bi bi-google" aria-hidden="true"></i> Sign in with Google</a></p>
@endsection
