<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A show from the LezWatch.TV app catalogue, cached locally by `lwtv:sync`.
 * Fields follow docs/api/app-catalogue-v1.md.
 */
class Show extends Model
{
    public $incrementing = false;

    protected $keyType = 'int';

    protected $fillable = [
        'id', 'title', 'slug', 'url', 'on_air',
        'year_start', 'year_end', 'seasons', 'queer_death', 'trigger', 'star', 'we_love',
        'lwtv_score', 'viewer_score', 'viewer_votes', 'tmdb_id',
        'formats', 'countries', 'stations', 'genres', 'tropes', 'similar',
    ];

    protected function casts(): array
    {
        return [
            'on_air' => 'boolean',
            'queer_death' => 'boolean',
            'we_love' => 'boolean',
            'seasons' => 'integer',
            'year_start' => 'integer',
            'year_end' => 'integer',
            'lwtv_score' => 'integer',
            'viewer_score' => 'float',
            'viewer_votes' => 'integer',
            'tmdb_id' => 'integer',
            'formats' => 'array',
            'countries' => 'array',
            'stations' => 'array',
            'genres' => 'array',
            'tropes' => 'array',
            'similar' => 'array',
        ];
    }
}
