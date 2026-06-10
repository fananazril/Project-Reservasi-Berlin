-- migration_extras.sql
-- Jalankan query ini di phpMyAdmin Hostinger
-- Tabel tambahan yang dibutuhkan oleh backend PHP

-- ── Tabel brute-force login protection ───────────────────────
CREATE TABLE IF NOT EXISTS login_attempts (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ip            VARCHAR(45)  NOT NULL,
  attempt_count INT          NOT NULL DEFAULT 1,
  window_start  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  blocked_until DATETIME     NULL,
  INDEX idx_ip (ip)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── Tabel rate limit booking per IP ──────────────────────────
CREATE TABLE IF NOT EXISTS ip_booking_limits (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ip            VARCHAR(45)  NOT NULL,
  attempt_count INT          NOT NULL DEFAULT 1,
  window_start  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ip (ip)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Catatan: tabel rate_limits (untuk WA) sudah ada di skema asli
-- Pastikan strukturnya seperti ini jika belum ada:
CREATE TABLE IF NOT EXISTS rate_limits (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  identifier      VARCHAR(20)  NOT NULL,
  identifier_type VARCHAR(10)  NOT NULL DEFAULT 'wa',
  attempt_count   INT          NOT NULL DEFAULT 1,
  window_start    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  blocked_until   DATETIME     NULL,
  INDEX idx_identifier (identifier, identifier_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
