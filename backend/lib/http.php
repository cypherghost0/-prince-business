<?php
declare(strict_types=1);

/**
 * Minimal HTTPS client used for SMS and payment providers.
 * Returns [statusCode, decodedJsonOrNull, rawBody]. Throws on network errors.
 */
function httpRequest(string $method, string $url, array $headers = [], ?string $body = null, int $timeout = 20): array
{
    if (!function_exists('curl_init')) {
        throw new RuntimeException('The PHP curl extension is required. Enable extension=curl in php.ini.');
    }

    $handle = curl_init($url);
    curl_setopt_array($handle, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_FOLLOWLOCATION => false,
    ]);
    if ($body !== null) {
        curl_setopt($handle, CURLOPT_POSTFIELDS, $body);
    }

    $raw = curl_exec($handle);
    if ($raw === false) {
        $error = curl_error($handle);
        curl_close($handle);
        throw new RuntimeException('Network error contacting ' . (string)parse_url($url, PHP_URL_HOST) . ': ' . $error);
    }
    $status = (int)curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    curl_close($handle);

    $json = json_decode((string)$raw, true);
    return [$status, is_array($json) ? $json : null, (string)$raw];
}
