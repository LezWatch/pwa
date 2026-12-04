<?php

namespace Tests\Unit;

use App\Ratings\Base64Url;
use App\Ratings\Signature;
use PHPUnit\Framework\TestCase;

class RatingSignatureTest extends TestCase
{
    /** @return array<string, mixed> */
    private function vectors(): array
    {
        return json_decode(file_get_contents(__DIR__.'/../Fixtures/ratings/vectors.json'), true, 512, JSON_THROW_ON_ERROR);
    }

    public function test_every_valid_vector_verifies(): void
    {
        $v = $this->vectors();

        $this->assertNotEmpty($v['valid']);
        foreach ($v['valid'] as $case) {
            $this->assertTrue(Signature::verify($v['publicKey'], $case['message'], $case['signature']), $case['purpose']);
        }
    }

    public function test_every_invalid_vector_fails(): void
    {
        $v = $this->vectors();

        $this->assertNotEmpty($v['invalid']);
        foreach ($v['invalid'] as $case) {
            $this->assertFalse(Signature::verify($case['publicKey'], $case['message'], $case['signature']), $case['why']);
        }
    }

    public function test_puzzle_vector_solves_and_fails_as_recorded(): void
    {
        $p = $this->vectors()['pow'];

        $this->assertTrue($this->solves($p, $p['solves']));
        $this->assertFalse($this->solves($p, $p['fails']));
        for ($i = 0; $i < $p['solves']; $i++) {
            $this->assertFalse($this->solves($p, $i), "counter {$i} must not solve");
        }
    }

    /** @param array<string, mixed> $p */
    private function solves(array $p, int $counter): bool
    {
        $hash = hash('sha256', "lwtv-pow:v1:{$p['token']}:{$p['publicKey']}:{$counter}", true);
        $bits = $p['difficulty'];
        for ($i = 0; $bits > 0; $i++, $bits -= 8) {
            $mask = $bits >= 8 ? 0xFF : (0xFF << (8 - $bits)) & 0xFF;
            if ((ord($hash[$i]) & $mask) !== 0) {
                return false;
            }
        }

        return true;
    }

    public function test_garbage_input_returns_false(): void
    {
        $v = $this->vectors();
        $good = $v['valid'][0];

        $this->assertFalse(Signature::verify('', $good['message'], $good['signature']));
        $this->assertFalse(Signature::verify(substr($v['publicKey'], 0, 42), $good['message'], $good['signature']));
        $this->assertFalse(Signature::verify(str_repeat('A', 44), $good['message'], $good['signature'])); // 33 bytes
        $this->assertFalse(Signature::verify($v['publicKey'].'=', $good['message'], $good['signature']));
        $this->assertFalse(Signature::verify($v['publicKey'], $good['message'], str_repeat('!', 86)));
        $this->assertFalse(Signature::verify($v['publicKey'], $good['message'], ''));
    }

    public function test_non_canonical_spellings_are_rejected(): void
    {
        $v = $this->vectors();
        $good = $v['valid'][0];

        $this->assertNotNull(Base64Url::decode($v['publicKey']));
        $key = substr($v['publicKey'], 0, -1);
        foreach (['h', 'i', 'j'] as $last) {
            $this->assertNull(Base64Url::decode($key.$last), "key ending {$last}");
            $this->assertFalse(Signature::verify($key.$last, $good['message'], $good['signature']), "key ending {$last}");
        }

        // The last character of a 64-byte signature carries four spare bits.
        $sig = substr($good['signature'], 0, -1);
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
        $alt = $alphabet[strpos($alphabet, $good['signature'][-1]) + 1]; // differs only in the spare bits
        $this->assertNotNull(Base64Url::decode($good['signature']));
        $this->assertNull(Base64Url::decode($sig.$alt));
        $this->assertFalse(Signature::verify($v['publicKey'], $good['message'], $sig.$alt));
    }

    public function test_base64url_round_trips_and_rejects_bad_input(): void
    {
        $bytes = "\x00\xfb\xff\x10\x7f";
        $this->assertSame($bytes, Base64Url::decode(Base64Url::encode($bytes)));
        $this->assertStringNotContainsString('=', Base64Url::encode($bytes));
        $this->assertSame('', Base64Url::decode(''));

        $this->assertNull(Base64Url::decode('AA=='));
        $this->assertNull(Base64Url::decode('AA+/'));
        $this->assertNull(Base64Url::decode('A'));
        $this->assertNull(Base64Url::decode('AAAAA'));
        $this->assertNull(Base64Url::decode("AA\n"));
    }
}
