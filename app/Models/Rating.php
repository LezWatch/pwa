<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One current vote per key and show. The table has no id: the pair
 * (rating_key_id, show_id) is unique, and a new vote overwrites the old one.
 *
 * The model has no primary key, so write through Rating::upsert(...) or the
 * query builder, and delete through where(...)->delete(). Instance save() and
 * delete() do not work on loaded rows.
 */
class Rating extends Model
{
    public const CREATED_AT = null;

    public $incrementing = false;

    protected $primaryKey = null;

    protected $fillable = ['rating_key_id', 'show_id', 'stars', 'signed_at', 'updated_at'];

    protected function casts(): array
    {
        return [
            'rating_key_id' => 'integer',
            'show_id' => 'integer',
            'stars' => 'integer',
            'signed_at' => 'integer',
            'updated_at' => 'datetime',
        ];
    }

    public function ratingKey(): BelongsTo
    {
        return $this->belongsTo(RatingKey::class, 'rating_key_id');
    }
}
