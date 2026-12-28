-- Go Campcuss schema. Runs on every start (CREATE TABLE IF NOT EXISTS), so it is idempotent.
-- Compatible with MySQL 5.7+/8.x and MariaDB 10.3+ (XAMPP, Laragon, Docker).
-- Statements are separated by semicolons; do not put a semicolon inside a comment or string.

CREATE TABLE IF NOT EXISTS users (
  id            CHAR(16)     NOT NULL,
  name          VARCHAR(60)  NOT NULL,
  email         VARCHAR(120) NOT NULL,
  phone         VARCHAR(20)  NOT NULL,
  role          VARCHAR(16)  NOT NULL,
  status        VARCHAR(16)  NOT NULL,
  pass_hash     VARCHAR(255) NOT NULL,
  balance       BIGINT       NOT NULL DEFAULT 0,
  vehicle_type  VARCHAR(8)   NULL,
  vehicle_plate VARCHAR(16)  NULL,
  vehicle_model VARCHAR(40)  NULL,
  vehicle_color VARCHAR(20)  NULL,
  online        TINYINT(1)   NOT NULL DEFAULT 0,
  lat           DOUBLE       NOT NULL DEFAULT 0,
  lng           DOUBLE       NOT NULL DEFAULT 0,
  heading       DOUBLE       NOT NULL DEFAULT 0,
  loc_updated   DATETIME(3)  NULL,
  active_order  CHAR(16)     NULL,
  rating_sum    INT          NOT NULL DEFAULT 0,
  rating_count  INT          NOT NULL DEFAULT 0,
  created_at    DATETIME(3)  NOT NULL,
  qris_image    MEDIUMTEXT   NULL,
  qris_status   VARCHAR(10)  NULL,
  dues          BIGINT       NOT NULL DEFAULT 0,
  due_since     DATETIME(3)  NULL,
  doc_photo     MEDIUMTEXT   NULL,
  doc_ktp       MEDIUMTEXT   NULL,
  doc_ktm       MEDIUMTEXT   NULL,
  doc_sim       MEDIUMTEXT   NULL,
  doc_review    TEXT         NULL,
  avatar        MEDIUMTEXT   NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role_status (role, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id              CHAR(16)     NOT NULL,
  code            VARCHAR(16)  NOT NULL,
  customer_id     CHAR(16)     NOT NULL,
  driver_id       CHAR(16)     NULL,
  service         VARCHAR(20)  NOT NULL,
  pickup_lat      DOUBLE       NOT NULL,
  pickup_lng      DOUBLE       NOT NULL,
  pickup_address  VARCHAR(255) NOT NULL,
  dropoff_lat     DOUBLE       NOT NULL,
  dropoff_lng     DOUBLE       NOT NULL,
  dropoff_address VARCHAR(255) NOT NULL,
  distance_km     DOUBLE       NOT NULL,
  duration_min    INT          NOT NULL,
  fare            BIGINT       NOT NULL,
  fee             BIGINT       NOT NULL,
  driver_earning  BIGINT       NOT NULL,
  payment         VARCHAR(8)   NOT NULL,
  notes           VARCHAR(300) NOT NULL DEFAULT '',
  status          VARCHAR(12)  NOT NULL,
  rating          TINYINT      NOT NULL DEFAULT 0,
  review          VARCHAR(300) NOT NULL DEFAULT '',
  cancel_reason   VARCHAR(255) NOT NULL DEFAULT '',
  cancelled_by    VARCHAR(16)  NOT NULL DEFAULT '',
  created_at      DATETIME(3)  NOT NULL,
  accepted_at     DATETIME(3)  NULL,
  arrived_at      DATETIME(3)  NULL,
  started_at      DATETIME(3)  NULL,
  completed_at    DATETIME(3)  NULL,
  paid_at         DATETIME(3)  NULL,
  cancelled_at    DATETIME(3)  NULL,
  PRIMARY KEY (id),
  KEY idx_orders_code (code),
  KEY idx_orders_customer (customer_id, created_at),
  KEY idx_orders_driver (driver_id, created_at),
  KEY idx_orders_status (status),
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES users (id),
  CONSTRAINT fk_orders_driver FOREIGN KEY (driver_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only ledger of every balance change. seq keeps insertion order.
CREATE TABLE IF NOT EXISTS transactions (
  seq        BIGINT       NOT NULL AUTO_INCREMENT,
  id         CHAR(16)     NOT NULL,
  user_id    CHAR(16)     NOT NULL,
  type       VARCHAR(16)  NOT NULL,
  amount     BIGINT       NOT NULL,
  balance    BIGINT       NOT NULL,
  order_id   CHAR(16)     NULL,
  note       VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME(3)  NOT NULL,
  PRIMARY KEY (seq),
  UNIQUE KEY uq_transactions_id (id),
  KEY idx_transactions_user (user_id, seq),
  CONSTRAINT fk_transactions_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Manual top-up and withdrawal requests (no payment gateway).
CREATE TABLE IF NOT EXISTS wallet_requests (
  id           CHAR(16)     NOT NULL,
  user_id      CHAR(16)     NOT NULL,
  type         VARCHAR(10)  NOT NULL,
  amount       BIGINT       NOT NULL,
  note         VARCHAR(200) NOT NULL DEFAULT '',
  status       VARCHAR(10)  NOT NULL,
  resolve_note VARCHAR(200) NOT NULL DEFAULT '',
  created_at   DATETIME(3)  NOT NULL,
  resolved_at  DATETIME(3)  NULL,
  proof        MEDIUMTEXT   NULL,
  PRIMARY KEY (id),
  KEY idx_wallet_requests_status (status, created_at),
  CONSTRAINT fk_wallet_requests_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS locations (
  id         CHAR(16)    NOT NULL,
  name       VARCHAR(60) NOT NULL,
  category   VARCHAR(30) NOT NULL DEFAULT '',
  lat        DOUBLE      NOT NULL,
  lng        DOUBLE      NOT NULL,
  sort_order INT         NOT NULL DEFAULT 0,
  image      MEDIUMTEXT  NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS services (
  service_key VARCHAR(20)  NOT NULL,
  name        VARCHAR(40)  NOT NULL,
  description VARCHAR(255) NOT NULL DEFAULT '',
  vehicle     VARCHAR(8)   NOT NULL,
  base_fare   BIGINT       NOT NULL,
  per_km      BIGINT       NOT NULL,
  min_fare    BIGINT       NOT NULL,
  enabled     TINYINT(1)   NOT NULL DEFAULT 1,
  sort_order  INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (service_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Exactly one row (id = 1).
CREATE TABLE IF NOT EXISTS settings (
  id                 TINYINT      NOT NULL,
  campus_name        VARCHAR(60)  NOT NULL,
  center_lat         DOUBLE       NOT NULL,
  center_lng         DOUBLE       NOT NULL,
  platform_fee_pct   INT          NOT NULL,
  search_radius_km   DOUBLE       NOT NULL,
  search_timeout_sec INT          NOT NULL,
  max_distance_km    DOUBLE       NOT NULL,
  min_topup          BIGINT       NOT NULL,
  min_withdraw       BIGINT       NOT NULL,
  topup_instructions TEXT         NOT NULL,
  pay_methods        TEXT         NULL,
  pay_qris           MEDIUMTEXT   NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Small key/value table (holds the JWT signing secret).
CREATE TABLE IF NOT EXISTS meta (
  k VARCHAR(32)  NOT NULL,
  v VARCHAR(255) NOT NULL,
  PRIMARY KEY (k)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
