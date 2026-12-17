/**
 * Idempotently ensures Milestone M8 (Offline Idempotency, Payment Split,
 * ETA e-Receipt Async Queue, Insurance Claims Aging, and Delivery Custody)
 * additive schema objects exist on boot.
 */
const hasTable = async (conn, tableName) => {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?`,
    [tableName],
  );
  return Number(rows?.[0]?.cnt || 0) > 0;
};

const hasColumn = async (conn, tableName, columnName) => {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?`,
    [tableName, columnName],
  );
  return Number(rows?.[0]?.cnt || 0) > 0;
};

const ensureM12Schema = async (conn) => {
  try {
    // 0. Server-Side JWT Revocation (`users.token_version`)
    if (await hasTable(conn, "users")) {
      if (!(await hasColumn(conn, "users", "token_version"))) {
        await conn.query(`ALTER TABLE users ADD COLUMN token_version INT NOT NULL DEFAULT 1`);
      }
    }

    // 1. Additive payment-split & channel columns on `sales` if table exists
    if (await hasTable(conn, "sales")) {
      const salesCols = [
        ["idempotency_key", "VARCHAR(128) NULL"],
        ["payment_method", "VARCHAR(32) NOT NULL DEFAULT 'cash'"],
        ["cash_amount", "DECIMAL(12,2) NOT NULL DEFAULT 0.00"],
        ["card_amount", "DECIMAL(12,2) NOT NULL DEFAULT 0.00"],
        ["insurance_copay", "DECIMAL(12,2) NOT NULL DEFAULT 0.00"],
        ["insurance_claim", "DECIMAL(12,2) NOT NULL DEFAULT 0.00"],
        ["sales_channel", "VARCHAR(32) NOT NULL DEFAULT 'POS_DIRECT'"],
      ];
      for (const [col, def] of salesCols) {
        if (!(await hasColumn(conn, "sales", col))) {
          await conn.query(`ALTER TABLE sales ADD COLUMN ${col} ${def}`);
        }
      }
    }

    // 2. Offline-First POS Idempotency Registry (composite PK prevents cross-branch collisions)
    await conn.query(
      `CREATE TABLE IF NOT EXISTS sale_idempotency_keys (
         branch_id INT NOT NULL,
         idempotency_key VARCHAR(128) NOT NULL,
         sale_id INT NULL,
         response_json JSON NOT NULL,
         created_by INT NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (branch_id, idempotency_key),
         INDEX idx_sale_idem_branch_date (branch_id, created_at)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    // Upgrade pre-42aa10f tables that still have single-column PRIMARY KEY (idempotency_key)
    try {
      const [pkCols] = await conn.query(
        `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'sale_idempotency_keys'
           AND INDEX_NAME = 'PRIMARY'`,
      );
      const pkNames = new Set(pkCols.map((r) => String(r.COLUMN_NAME || "").toLowerCase()));
      if (pkNames.size > 0 && !pkNames.has("branch_id")) {
        await conn.query(
          `ALTER TABLE sale_idempotency_keys DROP PRIMARY KEY, ADD PRIMARY KEY (branch_id, idempotency_key)`,
        );
      }
    } catch (pkErr) {
      console.warn("[ensureM12Schema] PK migration check warning:", pkErr?.message || pkErr);
    }

    // 3. ETA e-Receipt Async Sync Queue (UUID + QR without blocking POS)
    await conn.query(
      `CREATE TABLE IF NOT EXISTS eta_receipts_queue (
         queue_id INT AUTO_INCREMENT PRIMARY KEY,
         branch_id INT NOT NULL,
         sale_id INT NULL,
         receipt_uuid CHAR(36) NOT NULL,
         receipt_type ENUM('SALE','CREDIT_NOTE') NOT NULL DEFAULT 'SALE',
         total_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
         qr_payload TEXT NOT NULL,
         status ENUM('pending','submitted','valid','failed') NOT NULL DEFAULT 'pending',
         retry_count INT NOT NULL DEFAULT 0,
         last_error VARCHAR(500) NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
         INDEX idx_eta_queue_branch_status (branch_id, status, created_at),
         CONSTRAINT fk_eta_queue_branch
           FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    // 4. Medical Insurance Claims Aging (Co-Pay vs AR Claims)
    await conn.query(
      `CREATE TABLE IF NOT EXISTS insurance_claims (
         claim_id INT AUTO_INCREMENT PRIMARY KEY,
         branch_id INT NOT NULL,
         sale_id INT NULL,
         insurer_name VARCHAR(150) NOT NULL DEFAULT 'Medical Insurance',
         policy_number VARCHAR(100) NULL,
         copay_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
         claim_amount DECIMAL(12,2) NOT NULL,
         collected_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
         status ENUM('pending','submitted','overdue','collected') NOT NULL DEFAULT 'pending',
         collected_at TIMESTAMP NULL,
         collected_by INT NULL,
         notes VARCHAR(500) NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         INDEX idx_insurance_claims_branch_status (branch_id, status, created_at),
         CONSTRAINT fk_insurance_claims_branch
           FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    // 5. Delivery Rider Custody & COD Settlements
    await conn.query(
      `CREATE TABLE IF NOT EXISTS delivery_custody (
         custody_id INT AUTO_INCREMENT PRIMARY KEY,
         branch_id INT NOT NULL,
         sale_id INT NULL,
         rider_name VARCHAR(150) NOT NULL DEFAULT 'Delivery Rider',
         delivery_code VARCHAR(32) NOT NULL,
         cod_amount DECIMAL(12,2) NOT NULL,
         settled_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
         status ENUM('out_for_delivery','delivered','settled') NOT NULL DEFAULT 'out_for_delivery',
         settled_at TIMESTAMP NULL,
         settled_by INT NULL,
         notes VARCHAR(500) NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         INDEX idx_delivery_custody_branch_status (branch_id, status, created_at),
         CONSTRAINT fk_delivery_custody_branch
           FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    console.log("M12 (M8) schema verified (idempotency, eta_receipts_queue, insurance_claims, delivery_custody)");
  } catch (err) {
    console.warn("[ensureM12Schema] Warning while checking M12 schema:", err?.message || err);
  }
};

module.exports = ensureM12Schema;
