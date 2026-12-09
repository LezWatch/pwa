<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * enrolled_at and updated_at now keep the day only, so a stored time can't be matched
     * to a line in the host's access log (#132). This rounds the rows already stored.
     * signed_at is left alone: the "newer than" rule needs it to the second.
     */
    public function up(): void
    {
        DB::table('rating_keys')->update(['enrolled_at' => DB::raw("date(enrolled_at) || ' 00:00:00'")]);
        DB::table('ratings')->update(['updated_at' => DB::raw("date(updated_at) || ' 00:00:00'")]);
    }

    public function down(): void
    {
        // The times rounded away are gone, by design.
    }
};
