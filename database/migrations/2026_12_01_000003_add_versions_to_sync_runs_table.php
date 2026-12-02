<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sync_runs', function (Blueprint $table) {
            $table->string('catalogue_version')->nullable();
            $table->string('availability_version')->nullable();
            $table->boolean('catalogue_changed')->nullable();
            $table->boolean('availability_changed')->nullable();
            $table->unsignedInteger('availability_dropped')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('sync_runs', function (Blueprint $table) {
            $table->dropColumn([
                'catalogue_version', 'availability_version',
                'catalogue_changed', 'availability_changed', 'availability_dropped',
            ]);
        });
    }
};
