const pool = require("../../config/db");

/**
 * Returns all branches with assigned user counts, optionally filtered by is_active.
 * @param {boolean|null} [isActive=null]
 */
const findAll = async (isActive = null) => {
  let sql = `
    SELECT
      b.branch_id,
      b.branch_name,
      b.branch_code,
      b.address,
      b.phone,
      b.tax_registration_no,
      b.gln_code,
      b.eta_pos_serial,
      b.eta_client_id,
      (b.eta_client_secret_enc IS NOT NULL) AS has_eta_secret,
      b.is_active,
      b.created_at,
      COALESCE(uc.user_count, 0) AS user_count,
      (
        SELECT u2.full_name
        FROM users u2
        JOIN roles r2 ON r2.role_id = u2.role_id
        WHERE u2.branch_id = b.branch_id
          AND u2.account_status = 'active'
        ORDER BY CASE r2.role_name
          WHEN 'manager' THEN 1
          WHEN 'admin' THEN 2
          WHEN 'pharmacist' THEN 3
          ELSE 4
        END, u2.user_id ASC
        LIMIT 1
      ) AS manager_name,
      COALESCE(ist.total_units, 0) AS total_units,
      COALESCE(ist.batch_count, 0) AS batch_count,
      COALESCE(lst.low_stock_count, 0) AS low_stock_count
    FROM branches b
    LEFT JOIN (
      SELECT branch_id, COUNT(*) AS user_count
      FROM users
      GROUP BY branch_id
    ) uc ON uc.branch_id = b.branch_id
    LEFT JOIN (
      SELECT
        branch_id,
        SUM(quantity) AS total_units,
        SUM(CASE WHEN quantity > 0 THEN 1 ELSE 0 END) AS batch_count
      FROM inventory
      GROUP BY branch_id
    ) ist ON ist.branch_id = b.branch_id
    LEFT JOIN (
      SELECT branch_id, COUNT(*) AS low_stock_count
      FROM (
        SELECT i.branch_id, m.medicine_id, m.minimum_stock, SUM(i.quantity) AS med_qty
        FROM inventory i
        JOIN batches ba ON ba.batch_id = i.batch_id
        JOIN medicines m ON m.medicine_id = ba.medicine_id
        GROUP BY i.branch_id, m.medicine_id, m.minimum_stock
        HAVING med_qty <= m.minimum_stock
      ) t
      GROUP BY branch_id
    ) lst ON lst.branch_id = b.branch_id
  `;
  const params = [];

  if (typeof isActive === "boolean") {
    sql += ` WHERE b.is_active = ?`;
    params.push(isActive ? 1 : 0);
  }

  sql += ` ORDER BY b.branch_id ASC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

/**
 * Finds a branch by ID including assigned user count.
 * @param {number} branchId
 */
const findById = async (branchId) => {
  const [rows] = await pool.execute(
    `SELECT
       b.branch_id,
       b.branch_name,
       b.branch_code,
       b.address,
       b.phone,
       b.tax_registration_no,
       b.gln_code,
       b.eta_pos_serial,
       b.eta_client_id,
       (b.eta_client_secret_enc IS NOT NULL) AS has_eta_secret,
       b.is_active,
       b.created_at,
       COUNT(u.user_id) AS user_count
     FROM branches b
     LEFT JOIN users u ON u.branch_id = b.branch_id
     WHERE b.branch_id = ?
     GROUP BY b.branch_id
     LIMIT 1`,
    [branchId],
  );

  return rows[0] || null;
};

/**
 * Finds a branch by its unique branch_code.
 * @param {string} branchCode
 */
const findByCode = async (branchCode) => {
  const [rows] = await pool.execute(
    `SELECT branch_id, branch_name, branch_code, is_active
     FROM branches
     WHERE branch_code = ?
     LIMIT 1`,
    [branchCode],
  );

  return rows[0] || null;
};

/**
 * Inserts a new active branch.
 */
const createBranch = async ({
  branch_name,
  branch_code,
  address,
  phone,
  tax_registration_no = null,
  gln_code = null,
  eta_pos_serial = null,
  eta_client_id = null,
  eta_client_secret_enc = null,
}) => {
  const [result] = await pool.execute(
    `INSERT INTO branches (
       branch_name, branch_code, address, phone,
       tax_registration_no, gln_code, eta_pos_serial, eta_client_id, eta_client_secret_enc,
       is_active
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
    [
      branch_name,
      branch_code,
      address ?? null,
      phone ?? null,
      tax_registration_no ?? null,
      gln_code ?? null,
      eta_pos_serial ?? null,
      eta_client_id ?? null,
      eta_client_secret_enc ?? null,
    ],
  );

  return result.insertId;
};

/**
 * Updates branch metadata fields.
 */
const updateBranch = async (branchId, fields) => {
  const allowed = [
    "branch_name",
    "branch_code",
    "address",
    "phone",
    "tax_registration_no",
    "gln_code",
    "eta_pos_serial",
    "eta_client_id",
    "eta_client_secret_enc",
  ];
  const setClauses = [];
  const params = [];

  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      setClauses.push(`${key} = ?`);
      params.push(fields[key]);
    }
  }

  if (setClauses.length === 0) {
    return 0;
  }

  params.push(branchId);
  const [result] = await pool.execute(
    `UPDATE branches SET ${setClauses.join(", ")} WHERE branch_id = ?`,
    params,
  );

  return result.affectedRows;
};

/**
 * Updates branch active status.
 */
const updateBranchStatus = async (branchId, isActive) => {
  const [result] = await pool.execute(
    `UPDATE branches SET is_active = ? WHERE branch_id = ?`,
    [isActive ? 1 : 0, branchId],
  );

  return result.affectedRows;
};

const execOptionalTable = async (conn, sql, params) => {
  try {
    await conn.execute(sql, params);
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) return;
    throw err;
  }
};

/**
 * Permanently deletes a branch and all dependent records (users, inventory,
 * sales, purchases, transfers, stock movements, notifications, AI recommendations,
 * audit records, and monitoring alerts) inside a single atomic transaction.
 */
const deleteBranchCascade = async (branchId) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [userRows] = await conn.execute(
      `SELECT user_id FROM users WHERE branch_id = ?`,
      [branchId],
    );
    const userIds = userRows.map((r) => r.user_id);
    const hasUsers = userIds.length > 0;
    const placeholders = hasUsers ? userIds.map(() => "?").join(", ") : "";

    await conn.execute(
      hasUsers
        ? `DELETE FROM notifications WHERE branch_id = ? OR user_id IN (${placeholders})`
        : `DELETE FROM notifications WHERE branch_id = ?`,
      hasUsers ? [branchId, ...userIds] : [branchId],
    );

    await conn.execute(
      hasUsers
        ? `DELETE FROM ai_recommendations WHERE target_branch_id = ? OR source_branch_id = ? OR reviewed_by IN (${placeholders})`
        : `DELETE FROM ai_recommendations WHERE target_branch_id = ? OR source_branch_id = ?`,
      hasUsers ? [branchId, branchId, ...userIds] : [branchId, branchId],
    );

    const salesWhere = hasUsers
      ? `branch_id = ? OR sold_by IN (${placeholders})`
      : `branch_id = ?`;
    const salesParams = hasUsers ? [branchId, ...userIds] : [branchId];
    await conn.execute(
      `DELETE FROM sale_items WHERE sale_id IN (SELECT sale_id FROM sales WHERE ${salesWhere})`,
      salesParams,
    );
    await conn.execute(`DELETE FROM sales WHERE ${salesWhere}`, salesParams);

    const purchasesWhere = hasUsers
      ? `branch_id = ? OR requested_by IN (${placeholders}) OR approved_by IN (${placeholders})`
      : `branch_id = ?`;
    const purchasesParams = hasUsers ? [branchId, ...userIds, ...userIds] : [branchId];

    // Clean up M5 operational tables before purchases, stock_movements, and users.
    await execOptionalTable(
      conn,
      hasUsers
        ? `DELETE FROM inventory_scraps WHERE branch_id = ? OR performed_by IN (${placeholders})`
        : `DELETE FROM inventory_scraps WHERE branch_id = ?`,
      hasUsers ? [branchId, ...userIds] : [branchId],
    );
    await execOptionalTable(
      conn,
      hasUsers
        ? `DELETE FROM cycle_counts WHERE branch_id = ? OR performed_by IN (${placeholders})`
        : `DELETE FROM cycle_counts WHERE branch_id = ?`,
      hasUsers ? [branchId, ...userIds] : [branchId],
    );
    await execOptionalTable(
      conn,
      hasUsers
        ? `DELETE FROM supplier_returns WHERE branch_id = ? OR performed_by IN (${placeholders}) OR purchase_id IN (SELECT purchase_id FROM purchases WHERE ${purchasesWhere})`
        : `DELETE FROM supplier_returns WHERE branch_id = ? OR purchase_id IN (SELECT purchase_id FROM purchases WHERE ${purchasesWhere})`,
      hasUsers ? [branchId, ...userIds, ...purchasesParams] : [branchId, ...purchasesParams],
    );

    await conn.execute(
      `DELETE FROM purchase_items WHERE purchase_id IN (SELECT purchase_id FROM purchases WHERE ${purchasesWhere})`,
      purchasesParams,
    );
    await conn.execute(`DELETE FROM purchases WHERE ${purchasesWhere}`, purchasesParams);

    const transfersWhere = hasUsers
      ? `source_branch_id = ? OR destination_branch_id = ? OR requested_by IN (${placeholders}) OR approved_by IN (${placeholders})`
      : `source_branch_id = ? OR destination_branch_id = ?`;
    const transfersParams = hasUsers
      ? [branchId, branchId, ...userIds, ...userIds]
      : [branchId, branchId];
    await conn.execute(
      `DELETE FROM transfer_items WHERE transfer_id IN (SELECT transfer_id FROM transfers WHERE ${transfersWhere})`,
      transfersParams,
    );
    await conn.execute(`DELETE FROM transfers WHERE ${transfersWhere}`, transfersParams);

    await conn.execute(
      hasUsers
        ? `DELETE FROM stock_movements WHERE branch_id = ? OR performed_by IN (${placeholders})`
        : `DELETE FROM stock_movements WHERE branch_id = ?`,
      hasUsers ? [branchId, ...userIds] : [branchId],
    );

    // Clean up AI audit & monitoring tables (optional if migrations were not run in a test DB).
    if (hasUsers) {
      await execOptionalTable(
        conn,
        `DELETE FROM recommendation_approvals WHERE reviewer_user_id IN (${placeholders})`,
        userIds,
      );
    }
    await execOptionalTable(
      conn,
      `DELETE FROM audit_recommendations WHERE source_branch_id = ? OR destination_branch_id = ?`,
      [branchId, branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM audit_findings WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM inventory_alerts WHERE branch_id = ?`,
      [branchId],
    );

    // Clean up M8 sub-location tables and M7 orderpoints before users & branches.
    await execOptionalTable(
      conn,
      hasUsers
        ? `DELETE FROM location_transfers WHERE branch_id = ? OR performed_by IN (${placeholders})`
        : `DELETE FROM location_transfers WHERE branch_id = ?`,
      hasUsers ? [branchId, ...userIds] : [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM inventory_location_stock WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM branch_locations WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM branch_orderpoints WHERE branch_id = ?`,
      [branchId],
    );
    if (hasUsers) {
      await execOptionalTable(
        conn,
        `UPDATE branch_orderpoints SET updated_by = NULL WHERE updated_by IN (${placeholders})`,
        userIds,
      );
    }

    // M10/M11/M12 tables referencing branch_id or users(user_id)
    await execOptionalTable(
      conn,
      `DELETE FROM cash_ledger WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      hasUsers
        ? `DELETE FROM shifts WHERE branch_id = ? OR opened_by IN (${placeholders})`
        : `DELETE FROM shifts WHERE branch_id = ?`,
      hasUsers ? [branchId, ...userIds] : [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM lost_sales_log WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM branch_opex WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM eta_receipts_queue WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM insurance_claims WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM delivery_custody WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM sale_idempotency_keys WHERE branch_id = ?`,
      [branchId],
    );
    await execOptionalTable(
      conn,
      `DELETE FROM inter_entity_settlements WHERE source_branch_id = ? OR destination_branch_id = ?`,
      [branchId, branchId],
    );

    if (hasUsers) {
      // Preserve tamper-evident audit_logs hash chain by nulling user_id instead of deleting rows.
      await conn.execute(
        `UPDATE audit_logs SET user_id = NULL WHERE user_id IN (${placeholders})`,
        userIds,
      );
      await conn.execute(`DELETE FROM users WHERE branch_id = ?`, [branchId]);
    }

    await conn.execute(`DELETE FROM inventory WHERE branch_id = ?`, [branchId]);
    const [branchDel] = await conn.execute(`DELETE FROM branches WHERE branch_id = ?`, [branchId]);

    await conn.commit();
    return {
      deleted_rows: branchDel.affectedRows,
      deleted_users_count: userIds.length,
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
};

/**
 * Checks database connectivity for readiness/availability probes.
 */
const pingDatabase = async () => {
  await pool.query("SELECT 1 AS ok");
  return true;
};

module.exports = {
  findAll,
  findById,
  findByCode,
  createBranch,
  updateBranch,
  updateBranchStatus,
  deleteBranchCascade,
  pingDatabase,
};
