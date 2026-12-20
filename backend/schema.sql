-- Fresh-install schema. The application also creates and upgrades these
-- tables automatically (backend/lib/schema.php), so running this file is optional.

CREATE DATABASE IF NOT EXISTS prince_business
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE prince_business;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(120) NOT NULL,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(190) NULL,
  role VARCHAR(40) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  two_factor_method VARCHAR(10) NOT NULL DEFAULT 'none',
  totp_secret VARCHAR(255) NULL,
  totp_last_counter BIGINT NULL,
  profile_json JSON NOT NULL,
  failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  session_version INT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY users_username_unique (username),
  KEY users_role_index (role)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS user_registration_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(120) NOT NULL,
  name VARCHAR(160) NOT NULL,
  role VARCHAR(40) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  profile_json JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY registration_username_unique (username)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS password_reset_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY password_reset_user_unique (user_id),
  CONSTRAINT password_reset_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS app_state (
  state_key VARCHAR(80) NOT NULL,
  state_value JSON NOT NULL,
  state_version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (state_key),
  CONSTRAINT app_state_updated_by_fk
    FOREIGN KEY (updated_by) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS auth_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ip VARCHAR(45) NOT NULL,
  username VARCHAR(120) NOT NULL DEFAULT '',
  kind VARCHAR(20) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY auth_attempts_ip_index (kind, ip, created_at),
  KEY auth_attempts_user_index (kind, username, ip, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS app_meta (
  meta_key VARCHAR(80) NOT NULL,
  meta_value VARCHAR(255) NOT NULL,
  PRIMARY KEY (meta_key)
) ENGINE=InnoDB;

INSERT INTO app_meta (meta_key, meta_value) VALUES ('schema_version', '2')
  ON DUPLICATE KEY UPDATE meta_value = '2';
