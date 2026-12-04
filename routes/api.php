<?php

use App\Http\Controllers\AvailabilityController;
use App\Http\Controllers\Ratings\EnrollController;
use App\Http\Controllers\Ratings\RatingController;
use App\Http\Controllers\ShowController;
use Illuminate\Support\Facades\Route;

// Read-only catalogue for the PWA. No sessions or cookies (api middleware group).
Route::get('/shows', [ShowController::class, 'index']);
Route::get('/availability', [AvailabilityController::class, 'index']);

// Anonymous ratings. Also cookie-free; the bodies are JSON, checked by RatingInput.
Route::get('/enroll/challenge', [EnrollController::class, 'challenge']);
Route::post('/enroll', [EnrollController::class, 'enroll']);
Route::post('/ratings', [RatingController::class, 'store']);
Route::post('/ratings/withdraw', [RatingController::class, 'withdraw']);
Route::delete('/ratings', [RatingController::class, 'destroy']);
