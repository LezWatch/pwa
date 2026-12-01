<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * The last good response from one app route, as served to phones.
 */
class CatalogueSnapshot extends Model
{
    public const CATALOGUE = 'catalogue';

    public const AVAILABILITY = 'availability';

    protected $primaryKey = 'kind';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['kind', 'data_version', 'generated_at', 'body', 'catalogue_version', 'synced_at'];

    protected function casts(): array
    {
        return ['synced_at' => 'datetime'];
    }

    public static function of(string $kind): ?self
    {
        return self::find($kind);
    }
}
