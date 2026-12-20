<?php
declare(strict_types=1);

/*
 * Shared bootstrap: environment configuration, session settings and HTTP
 * security headers. Configuration is read from real environment variables
 * first, then from the .env file (path overridable with PRINCE_ENV_FILE).
 */

function loadEnvironmentFile(): void
{
    static $loaded = false;
    if ($loaded) {
        return;
    }
    $loaded = true;

    $file = getenv('PRINCE_ENV_FILE') ?: dirname(__DIR__) . DIRECTORY_SEPARATOR . '.env';
    if (!is_readable($file)) {
        return;
    }

    foreach (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#' || !str_contains($line, '=')) {
            continue;
        }
        [$key, $value] = explode('=', $line, 2);
        $key = trim($key);
        $value = trim($value);
        if (strlen($value) >= 2 &&
            (($value[0] === '"' && str_ends_with($value, '"')) ||
             ($value[0] === "'" && str_ends_with($value, "'")))) {
            $value = substr($value, 1, -1);
        }
        if ($key !== '' && getenv($key) === false) {
            putenv($key . '=' . $value);
            $_ENV[$key] = $value;
        }
    }
}

function env(string $key, string $default = ''): string
{
    loadEnvironmentFile();
    $value = getenv($key);
    return ($value === false || $value === '') ? $default : (string)$value;
}

function envInt(string $key, int $default): int
{
    $value = env($key);
    return preg_match('/^-?[0-9]+$/', $value) === 1 ? (int)$value : $default;
}

function envList(string $key): array
{
    $values = array_map(
        static fn(string $item): string => strtoupper(trim($item)),
        explode(',', env($key))
    );
    return array_values(array_filter($values, static fn(string $item): bool => $item !== ''));
}

function isProduction(): bool
{
    return strtolower(env('APP_ENV', 'production')) === 'production';
}

function isLocalEnvironment(): bool
{
    return strtolower(env('APP_ENV', 'production')) === 'local';
}

function requestIsHttps(): bool
{
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
        return true;
    }
    // Only trust the proxy header when explicitly configured.
    return env('TRUST_PROXY_HTTPS') === '1' &&
        strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
}

function sessionIdleSeconds(): int
{
    return max(60, min(8 * 3600, envInt('SESSION_IDLE_MINUTES', 15) * 60));
}

function startAppSession(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.gc_maxlifetime', (string)max(1440, sessionIdleSeconds()));
    session_name('prince_session');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => requestIsHttps(),
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
}

function sendSecurityHeaders(bool $isApi = false): void
{
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: same-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()');
    header('Cross-Origin-Opener-Policy: same-origin');
    if (requestIsHttps()) {
        header('Strict-Transport-Security: max-age=31536000');
    }
    if ($isApi) {
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
        return;
    }
    // 'unsafe-inline' is still required by the inline onclick handlers in index.php;
    // every other source is restricted to this origin.
    header(
        "Content-Security-Policy: default-src 'self'; " .
        "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " .
        "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; " .
        "frame-src 'self' blob: data:; object-src 'none'; base-uri 'self'; " .
        "form-action 'self'; frame-ancestors 'none'"
    );
}

/*
 * Symmetric encryption for secrets stored in the database (TOTP keys).
 * Uses APP_KEY (base64 or raw, 32+ bytes) with AES-256-GCM.
 */
function appKey(): string
{
    $key = env('APP_KEY');
    if (str_starts_with($key, 'base64:')) {
        $key = (string)base64_decode(substr($key, 7), true);
    }
    if (strlen($key) < 32) {
        throw new RuntimeException('APP_KEY is missing or too short. Open /backend/setup.php or set APP_KEY in .env.');
    }
    return hash('sha256', $key, true);
}

function encryptSecret(string $plain): string
{
    $iv = random_bytes(12);
    $tag = '';
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', appKey(), OPENSSL_RAW_DATA, $iv, $tag);
    if ($cipher === false) {
        throw new RuntimeException('Could not encrypt the secret.');
    }
    return 'v1:' . base64_encode($iv . $tag . $cipher);
}

function decryptSecret(string $stored): string
{
    if (!str_starts_with($stored, 'v1:')) {
        throw new RuntimeException('Unsupported secret format.');
    }
    $raw = (string)base64_decode(substr($stored, 3), true);
    if (strlen($raw) < 29) {
        throw new RuntimeException('Corrupted secret.');
    }
    $plain = openssl_decrypt(
        substr($raw, 28),
        'aes-256-gcm',
        appKey(),
        OPENSSL_RAW_DATA,
        substr($raw, 0, 12),
        substr($raw, 12, 16)
    );
    if ($plain === false) {
        throw new RuntimeException('The secret could not be decrypted. Was APP_KEY changed?');
    }
    return $plain;
}

/*
 * Creates .env from .env.example with a fresh APP_KEY when no configuration
 * exists yet. Returns true when a file was written.
 */
function ensureEnvironmentFile(): bool
{
    $root = dirname(__DIR__);
    $target = getenv('PRINCE_ENV_FILE') ?: $root . DIRECTORY_SEPARATOR . '.env';
    $example = $root . DIRECTORY_SEPARATOR . '.env.example';
    if (file_exists($target) || env('APP_KEY') !== '' || !is_readable($example) || !is_writable(dirname($target))) {
        return false;
    }
    $appKey = 'base64:' . base64_encode(random_bytes(32));
    $contents = (string)file_get_contents($example);
    $contents = (string)preg_replace('/^APP_KEY=.*$/m', 'APP_KEY=' . $appKey, $contents);
    if (@file_put_contents($target, $contents, LOCK_EX) === false) {
        return false;
    }
    @chmod($target, 0600);
    putenv('APP_KEY=' . $appKey);
    $_ENV['APP_KEY'] = $appKey;
    return true;
}
