<?php

namespace App\Catalogue;

use RuntimeException;

/**
 * A response arrived but the sync won't store it: it broke the contract, or
 * the catalogue shrank too far. The last good data stays.
 */
class SyncRefused extends RuntimeException {}
