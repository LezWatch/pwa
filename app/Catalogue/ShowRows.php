<?php

namespace App\Catalogue;

use Carbon\CarbonInterface;

/**
 * Turns a contract show into a `shows` row for upsert.
 */
final class ShowRows
{
    /** Columns copied as they are. */
    public const SCALARS = [
        'title', 'slug', 'url', 'on_air', 'year_start', 'year_end', 'seasons', 'queer_death',
        'trigger', 'star', 'we_love', 'lwtv_score', 'viewer_score', 'viewer_votes', 'tmdb_id',
    ];

    /** List columns, stored as JSON. */
    public const LISTS = ['formats', 'countries', 'stations', 'genres', 'tropes', 'similar'];

    /** Every column an upsert updates. */
    public const UPDATE = [...self::SCALARS, ...self::LISTS, 'updated_at'];

    /**
     * @param  array<string, mixed>  $show  a show that passed the contract, with its pending fields filled in
     * @return array<string, mixed>
     */
    public static function fromContract(array $show, CarbonInterface $now): array
    {
        $row = ['id' => $show['id']];
        foreach (self::SCALARS as $field) {
            $row[$field] = $show[$field];
        }
        // upsert() skips model casts, so encode the lists here.
        foreach (self::LISTS as $field) {
            $row[$field] = json_encode($show[$field], JSON_THROW_ON_ERROR);
        }
        $row['created_at'] = $now;
        $row['updated_at'] = $now;

        return $row;
    }
}
