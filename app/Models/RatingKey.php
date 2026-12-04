<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class RatingKey extends Model
{
    public $timestamps = false;

    protected $fillable = ['public_key', 'enrolled_at'];

    protected function casts(): array
    {
        return ['enrolled_at' => 'datetime'];
    }

    public function ratings(): HasMany
    {
        return $this->hasMany(Rating::class);
    }
}
