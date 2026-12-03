<?php

namespace App\Http\Controllers;

use Illuminate\View\View;

/** The single page the React app lives in, for `/` and `/setup/{step}`. */
class AppShellController extends Controller
{
    public function __invoke(): View
    {
        return view('app');
    }
}
