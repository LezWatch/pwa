<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The show fields from docs/api/app-catalogue-v1.md. Nullable, so rows from
 * the v1 sync stay valid until the first v2 sync fills them in.
 */
return new class extends Migration
{
    private const TERM_LISTS = ['formats', 'countries', 'stations', 'genres', 'tropes', 'similar'];

    public function up(): void
    {
        Schema::table('shows', function (Blueprint $table) {
            $table->unsignedSmallInteger('year_start')->nullable();
            $table->unsignedSmallInteger('year_end')->nullable();
            $table->boolean('queer_death')->default(false);
            $table->string('trigger', 8)->nullable();
            $table->string('star', 8)->nullable();
            $table->unsignedTinyInteger('lwtv_score')->nullable();
            $table->float('viewer_score')->nullable();
            $table->unsignedInteger('viewer_votes')->nullable();
            $table->unsignedInteger('tmdb_id')->nullable();
            foreach (self::TERM_LISTS as $column) {
                $table->json($column)->nullable();
            }
        });
    }

    public function down(): void
    {
        Schema::table('shows', function (Blueprint $table) {
            $table->dropColumn([
                'year_start', 'year_end', 'queer_death', 'trigger', 'star', 'lwtv_score',
                'viewer_score', 'viewer_votes', 'tmdb_id', ...self::TERM_LISTS,
            ]);
        });
    }
};
