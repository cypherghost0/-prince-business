<?php
declare(strict_types=1);

/* Applies database migrations from the command line: php backend/migrate.php */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/config.php';

if (ensureEnvironmentFile()) {
    echo "Created .env with a new APP_KEY. Review it before going live.\n";
}
database();
echo 'Database schema is at version ' . SCHEMA_VERSION . ".\n";
