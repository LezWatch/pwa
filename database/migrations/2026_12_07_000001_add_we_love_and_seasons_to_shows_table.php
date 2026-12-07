<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * `seasons` and `we_love` from docs/api/app-catalogue-v1.md (LezWatch/pwa#150).
 * Existing rows read as unknown and not loved until the next sync fills them in.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('shows', function (Blueprint $table) {
            $table->unsignedSmallInteger('seasons')->nullable();
            $table->boolean('we_love')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('shows', function (Blueprint $table) {
            $table->dropColumn(['seasons', 'we_love']);
        });
    }
};
