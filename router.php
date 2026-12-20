<?php
declare(strict_types=1);

/*
 * Router for PHP's built-in server: php -S 127.0.0.1:8000 router.php
 * Applies the same protection as .htaccess, which the built-in server ignores.
 */
$path = rawurldecode((string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));
$blocked = '#(^|/)\.|\.(sql|zip|xlsx|xls|md|log|bak|example|ini|sh)$|^/(private|storage)(/|$)|^/backend/(lib/|migrate\.php|schema\.sql)|^/router\.php$#i';

if (preg_match($blocked, $path) === 1) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Not found';
    return true;
}
if ($path === '/' || $path === '') {
    require __DIR__ . '/index.php';
    return true;
}
return false;
