<?php
declare(strict_types=1);

/* RFC 6238 time-based one-time passwords (Google Authenticator, Authy, Microsoft Authenticator). */

const TOTP_PERIOD = 30;
const TOTP_DIGITS = 6;

function base32Encode(string $binary): string
{
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $bits = '';
    foreach (str_split($binary) as $char) {
        $bits .= str_pad(decbin(ord($char)), 8, '0', STR_PAD_LEFT);
    }
    $output = '';
    foreach (str_split($bits, 5) as $chunk) {
        $output .= $alphabet[bindec(str_pad($chunk, 5, '0'))];
    }
    return $output;
}

function base32Decode(string $encoded): string
{
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $encoded = strtoupper(preg_replace('/[\s=-]/', '', $encoded) ?? '');
    $bits = '';
    foreach (str_split($encoded) as $char) {
        $position = strpos($alphabet, $char);
        if ($position === false) {
            throw new InvalidArgumentException('Invalid base32 secret.');
        }
        $bits .= str_pad(decbin($position), 5, '0', STR_PAD_LEFT);
    }
    $output = '';
    foreach (str_split($bits, 8) as $byte) {
        if (strlen($byte) === 8) {
            $output .= chr(bindec($byte));
        }
    }
    return $output;
}

function totpGenerateSecret(): string
{
    return base32Encode(random_bytes(20));
}

function totpCodeAt(string $secretBase32, int $counter): string
{
    $hash = hash_hmac('sha1', pack('J', $counter), base32Decode($secretBase32), true);
    $offset = ord($hash[19]) & 0x0f;
    $value = ((ord($hash[$offset]) & 0x7f) << 24) |
        (ord($hash[$offset + 1]) << 16) |
        (ord($hash[$offset + 2]) << 8) |
        ord($hash[$offset + 3]);
    return str_pad((string)($value % (10 ** TOTP_DIGITS)), TOTP_DIGITS, '0', STR_PAD_LEFT);
}

/**
 * Verifies a code within ±1 time step. Returns the matched counter, or null.
 * Codes at or below $lastCounter are rejected to prevent replay.
 */
function totpVerify(string $secretBase32, string $code, ?int $lastCounter = null): ?int
{
    $code = preg_replace('/\s+/', '', $code) ?? '';
    if (preg_match('/^[0-9]{6}$/', $code) !== 1) {
        return null;
    }
    $current = intdiv(time(), TOTP_PERIOD);
    for ($drift = -1; $drift <= 1; $drift++) {
        $counter = $current + $drift;
        if ($lastCounter !== null && $counter <= $lastCounter) {
            continue;
        }
        if (hash_equals(totpCodeAt($secretBase32, $counter), $code)) {
            return $counter;
        }
    }
    return null;
}

function totpUri(string $secretBase32, string $accountName, string $issuer): string
{
    return 'otpauth://totp/' . rawurlencode($issuer . ':' . $accountName) .
        '?secret=' . $secretBase32 .
        '&issuer=' . rawurlencode($issuer) .
        '&algorithm=SHA1&digits=' . TOTP_DIGITS . '&period=' . TOTP_PERIOD;
}
