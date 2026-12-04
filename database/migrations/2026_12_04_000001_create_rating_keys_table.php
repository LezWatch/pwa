<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('rating_keys', function (Blueprint $table) {
            $table->id();
            // Base64url raw public key. Nothing about who holds it.
            $table->string('public_key', 43)->unique();
            $table->timestamp('enrolled_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('rating_keys');
    }
};
