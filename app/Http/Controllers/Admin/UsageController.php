<?php

namespace App\Http\Controllers\Admin;

use App\Admin\UsageReport;
use App\Http\Controllers\Controller;
use Illuminate\View\View;

class UsageController extends Controller
{
    public function index(): View
    {
        return view('admin.usage', ['report' => UsageReport::now()]);
    }
}
