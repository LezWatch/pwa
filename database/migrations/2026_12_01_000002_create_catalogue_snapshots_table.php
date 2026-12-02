<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // One row per route. Kept in the database, not on disk, because the
        // app and scheduler containers share only the SQLite volume.
        Schema::create('catalogue_snapshots', function (Blueprint $table) {
            $table->string('kind', 16)->primary();
            $table->string('data_version');
            $table->string('generated_at');
            $table->longText('body');
            // Availability only: the catalogue data_version its strays were dropped against.
            $table->string('catalogue_version')->nullable();
            $table->timestamp('synced_at');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('catalogue_snapshots');
    }
};
