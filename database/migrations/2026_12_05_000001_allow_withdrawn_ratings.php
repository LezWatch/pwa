<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A null `stars` is a withdrawn vote. The row keeps the withdrawal's timestamp, so an
     * older vote replayed inside the window is stale rather than bringing the vote back.
     */
    public function up(): void
    {
        Schema::table('ratings', function (Blueprint $table) {
            $table->tinyInteger('stars')->nullable()->change();
        });
    }

    public function down(): void
    {
        // Withdrawn rows hold no vote; drop them before the column is required again.
        DB::table('ratings')->whereNull('stars')->delete();
        Schema::table('ratings', function (Blueprint $table) {
            $table->tinyInteger('stars')->nullable(false)->change();
        });
    }
};
