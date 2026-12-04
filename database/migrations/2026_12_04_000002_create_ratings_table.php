<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ratings', function (Blueprint $table) {
            $table->foreignId('rating_key_id')->constrained('rating_keys')->cascadeOnDelete();
            // No foreign key: a catalogue sync that drops a show must not delete votes.
            $table->unsignedInteger('show_id');
            $table->tinyInteger('stars');
            // The vote's own timestamp, for the "newer than" rule.
            $table->unsignedInteger('signed_at');
            $table->timestamp('updated_at');
            // One current vote per key and show.
            $table->unique(['rating_key_id', 'show_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ratings');
    }
};
