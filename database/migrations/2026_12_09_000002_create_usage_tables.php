<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Anonymous usage counts (#171). Only single totals: no row names a phone, holds a
     * combination of answers, or has a time finer than the week or the day (a created_at
     * or updated_at to the second would line up with the host's access log).
     */
    public function up(): void
    {
        // One total per week and answer: (week, 'version', '0.5.1'), (week, 'installed', 'true'),
        // (week, 'feature', 'rated'). `week` is the Monday (UTC) of the ISO week.
        Schema::create('usage_weekly', function (Blueprint $table) {
            $table->date('week');
            $table->string('dimension', 16);
            $table->string('value', 32);
            $table->unsignedInteger('count')->default(0);
            $table->unique(['week', 'dimension', 'value']);
        });

        // One total per UTC day, version and kind of error. Deleted after 180 days.
        Schema::create('usage_errors_daily', function (Blueprint $table) {
            $table->date('day');
            $table->string('version', 32);
            $table->string('kind', 16);
            $table->unsignedInteger('count')->default(0);
            $table->unique(['day', 'version', 'kind']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('usage_errors_daily');
        Schema::dropIfExists('usage_weekly');
    }
};
