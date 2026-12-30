<?php

use App\Http\Controllers\AppShellController;
use App\Http\Controllers\SwController;
use Illuminate\Support\Facades\Route;

Route::get('/', AppShellController::class);
Route::get('/shows', AppShellController::class);
Route::get('/tonight/new', AppShellController::class);
Route::get('/tonight/rewatch', AppShellController::class);
Route::get('/setup/{step}', AppShellController::class)->whereIn('step', ['1', '2', '3', '4', '5', '6']);
Route::get('/settings', AppShellController::class);
Route::get('/settings/not-for-me', AppShellController::class);
Route::get('/search', AppShellController::class);
Route::get('/help', AppShellController::class);
Route::get('/show/{id}', AppShellController::class)->where('id', '[1-9][0-9]*');
Route::get('/sw.js', [SwController::class, 'show']);
