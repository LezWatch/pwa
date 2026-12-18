<?php

use App\Http\Controllers\AvailabilityController;
use App\Http\Controllers\Ratings\AggregatesController;
use App\Http\Controllers\Ratings\EnrollController;
use App\Http\Controllers\Ratings\RatingController;
use App\Http\Controllers\ShowController;
use App\Http\Controllers\Usage\UsageController;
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

// Totals per show for LezWatch.TV's weekly ingest (#18). Bearer secret only.
Route::get('/ratings/aggregates', [AggregatesController::class, 'index']);

// Anonymous usage and error counts (#171). Cookie-free; the bodies are checked by UsageInput.
Route::post('/usage', [UsageController::class, 'ping']);
Route::post('/usage/errors', [UsageController::class, 'errors']);
