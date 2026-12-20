<?php
declare(strict_types=1);

/*
 * Idempotent schema migrations. They run automatically on the first database
 * connection after an upgrade (one cheap version check per request), and can
 * also be run manually with: php backend/migrate.php
 * Works on MySQL 8+ and MariaDB 10.4+.
 */

const SCHEMA_VERSION = 2;

function ensureSchema(PDO $pdo): void
{
    try {
        $version = (int)$pdo->query(
            "SELECT meta_value FROM app_meta WHERE meta_key = 'schema_version'"
        )->fetchColumn();
        if ($version >= SCHEMA_VERSION) {
            return;
        }
    } catch (PDOException $error) {
        // app_meta does not exist yet: run the migrations below.
    }

    if ((int)$pdo->query("SELECT GET_LOCK('prince_schema_migration', 30)")->fetchColumn() !== 1) {
        throw new RuntimeException('Database migration is already running. Try again shortly.');
    }
    try {
        runMigrations($pdo);
    } finally {
        $pdo->query("SELECT RELEASE_LOCK('prince_schema_migration')");
    }
}

function columnExists(PDO $pdo, string $table, string $column): bool
{
    $query = $pdo->prepare(
        'SELECT 1 FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?'
    );
    $query->execute([$table, $column]);
    return (bool)$query->fetchColumn();
}

function runMigrations(PDO $pdo): void
{
    $statements = [
        "CREATE TABLE IF NOT EXISTS app_meta (
            meta_key VARCHAR(80) NOT NULL,
            meta_value VARCHAR(255) NOT NULL,
            PRIMARY KEY (meta_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        "CREATE TABLE IF NOT EXISTS users (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            username VARCHAR(120) NOT NULL,
            name VARCHAR(160) NOT NULL,
            role VARCHAR(40) NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            profile_json LONGTEXT NOT NULL,
            failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
            locked_until DATETIME NULL,
            session_version INT UNSIGNED NOT NULL DEFAULT 0,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY users_username_unique (username),
            KEY users_role_index (role)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        "CREATE TABLE IF NOT EXISTS user_registration_requests (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            username VARCHAR(120) NOT NULL,
            name VARCHAR(160) NOT NULL,
            role VARCHAR(40) NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            profile_json LONGTEXT NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY registration_username_unique (username)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        "CREATE TABLE IF NOT EXISTS password_reset_requests (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            user_id BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY password_reset_user_unique (user_id),
            CONSTRAINT password_reset_user_fk
              FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        "CREATE TABLE IF NOT EXISTS app_state (
            state_key VARCHAR(80) NOT NULL,
            state_value LONGTEXT NOT NULL,
            state_version BIGINT UNSIGNED NOT NULL DEFAULT 1,
            updated_by BIGINT UNSIGNED NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (state_key),
            CONSTRAINT app_state_updated_by_fk
              FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        "CREATE TABLE IF NOT EXISTS auth_attempts (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            ip VARCHAR(45) NOT NULL,
            username VARCHAR(120) NOT NULL DEFAULT '',
            kind VARCHAR(20) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY auth_attempts_ip_index (kind, ip, created_at),
            KEY auth_attempts_user_index (kind, username, ip, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        "CREATE TABLE IF NOT EXISTS payments (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            deposit_id CHAR(36) NOT NULL,
            provider VARCHAR(40) NOT NULL,
            phone VARCHAR(20) NOT NULL,
            amount BIGINT UNSIGNED NOT NULL,
            currency CHAR(3) NOT NULL,
            status VARCHAR(20) NOT NULL,
            failure_code VARCHAR(60) NULL,
            failure_message VARCHAR(255) NULL,
            provider_transaction_id VARCHAR(120) NULL,
            sale_id VARCHAR(64) NULL,
            created_by BIGINT UNSIGNED NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY payments_deposit_unique (deposit_id),
            UNIQUE KEY payments_sale_unique (sale_id),
            KEY payments_status_index (status, created_at),
            CONSTRAINT payments_created_by_fk
              FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    ];
    foreach ($statements as $sql) {
        $pdo->exec($sql);
    }

    $userColumns = [
        'email' => 'ADD COLUMN email VARCHAR(190) NULL AFTER name',
        'two_factor_method' => "ADD COLUMN two_factor_method VARCHAR(10) NOT NULL DEFAULT 'none' AFTER password_hash",
        'totp_secret' => 'ADD COLUMN totp_secret VARCHAR(255) NULL AFTER two_factor_method',
        'totp_last_counter' => 'ADD COLUMN totp_last_counter BIGINT NULL AFTER totp_secret',
    ];
    foreach ($userColumns as $column => $definition) {
        if (!columnExists($pdo, 'users', $column)) {
            $pdo->exec('ALTER TABLE users ' . $definition);
        }
    }

    $save = $pdo->prepare(
        "INSERT INTO app_meta (meta_key, meta_value) VALUES ('schema_version', ?)
         ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)"
    );
    $save->execute([(string)SCHEMA_VERSION]);
}
