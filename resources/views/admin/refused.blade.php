@extends('admin.layout')

@section('title', 'No access')

@section('content')
    <h1>No access</h1>
    <p class="alert theme-danger" role="alert"><i class="bi bi-x-octagon" aria-hidden="true"></i> {{ $reason }}</p>
    <p><a class="btn-outline theme-primary" href="{{ route('admin.login') }}"><i class="bi bi-arrow-left" aria-hidden="true"></i> Back to sign in</a></p>
@endsection
