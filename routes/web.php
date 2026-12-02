<?php

use App\Http\Controllers\AppShellController;
use Illuminate\Support\Facades\Route;

Route::get('/', AppShellController::class);
Route::get('/setup/{step}', AppShellController::class)->whereIn('step', ['1', '2', '3', '4']);
