const pool = require("../../config/db");

const buildInventoryWhere = ({
  branchId = null,
  medicineId = null,
  expiringWithinDays = null,
  includeExpired = true,
  lowStockOnly = false,
  search = null,
} = {}) => {
  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`i.branch_id = ?`);
    params.push(branchId);
  }
  if (medicineId) {
    conditions.push(`m.medicine_id = ?`);
    params.push(medicineId);
  }
  if (!includeExpired) {
    conditions.push(`b.expiry_date > CURDATE()`);
  }
  if (typeof expiringWithinDays === "number") {
    conditions.push(`b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY)`);
    params.push(expiringWithinDays);
  }
  if (lowStockOnly) {
    conditions.push(`(i.quantity - i.reserved_quantity) <= COALESCE(op.min_quantity, m.minimum_stock)`);
  }
  if (search) {
    const like = `%${search}%`;
    conditions.push(`(m.medicine_name LIKE ? OR b.batch_number LIKE ? OR m.barcode LIKE ?)`);
    params.push(like, like, like);
  }

  return {
    whereSql: conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "",
    params,
  };
};

const findInventory = async (filters = {}) => {
  const { page = null, limit = null } = filters;
  const fromSql = `
    FROM inventory i
    INNER JOIN branches br ON i.branch_id = br.branch_id
    INNER JOIN batches b ON i.batch_id = b.batch_id
    INNER JOIN medicines m ON b.medicine_id = m.medicine_id
    LEFT JOIN branch_orderpoints op
      ON op.branch_id = i.branch_id AND op.medicine_id = m.medicine_id AND op.is_active = 1
  `;
  const selectSql = `
    SELECT
      i.inventory_id,
      i.branch_id,
      br.branch_name,
      i.batch_id,
      b.batch_number,
      b.expiry_date,
      b.removal_date,
      b.purchase_price,
      b.selling_price,
      m.medicine_id,
      m.medicine_name,
      m.generic_name,
      m.barcode,
      m.unit,
      m.minimum_stock,
      m.removal_days_before_expiry,
      COALESCE(op.min_quantity, m.minimum_stock) AS effective_min_stock,
      op.max_quantity AS orderpoint_max_quantity,
      COALESCE(op.order_multiple, 1) AS order_multiple,
      COALESCE(op.lead_time_days, 3) AS lead_time_days,
      i.quantity,
      i.reserved_quantity,
      (i.quantity - i.reserved_quantity) AS available_quantity,
      (b.expiry_date <= CURDATE()) AS is_expired,
      COALESCE(
        b.removal_date,
        CASE WHEN m.removal_days_before_expiry > 0
          THEN DATE_SUB(b.expiry_date, INTERVAL m.removal_days_before_expiry DAY)
          ELSE NULL END
      ) AS effective_removal_date,
      (
        COALESCE(
          b.removal_date,
          CASE WHEN m.removal_days_before_expiry > 0
            THEN DATE_SUB(b.expiry_date, INTERVAL m.removal_days_before_expiry DAY)
            ELSE NULL END
        ) <= CURDATE()
      ) AS is_past_removal_date,
      i.updated_at
  `;

  const { whereSql, params } = buildInventoryWhere(filters);
  const orderSql = ` ORDER BY i.branch_id ASC, b.expiry_date ASC, m.medicine_name ASC`;

  if (page || limit) {
    const safeLimit = Math.max(1, Math.min(500, Math.trunc(Number(limit || 20))));
    const safePage = Math.max(1, Math.trunc(Number(page || 1)));
    const offset = (safePage - 1) * safeLimit;
    const [[countRow]] = await pool.execute(`SELECT COUNT(*) AS total ${fromSql}${whereSql}`, params);
    const total = Number(countRow?.total || 0);
    const [rows] = await pool.execute(
      `${selectSql}${fromSql}${whereSql}${orderSql} LIMIT ${safeLimit} OFFSET ${offset}`,
      params,
    );
    return {
      rows,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  const [rows] = await pool.execute(`${selectSql}${fromSql}${whereSql}${orderSql} LIMIT 1000`, params);
  return rows;
};

const findMovements = async ({
  branchId = null,
  batchId = null,
  medicineId = null,
  movementType = null,
  limit = 100,
} = {}) => {
  let sql = `
    SELECT
      sm.movement_id,
      sm.branch_id,
      br.branch_name,
      sm.batch_id,
      b.batch_number,
      m.medicine_id,
      m.medicine_name,
      sm.movement_type,
      sm.quantity,
      sm.reference_type,
      sm.reference_id,
      sm.performed_by,
      u.full_name AS performed_by_name,
      sm.notes,
      sm.created_at
    FROM stock_movements sm
    INNER JOIN branches br ON sm.branch_id = br.branch_id
    INNER JOIN batches b ON sm.batch_id = b.batch_id
    INNER JOIN medicines m ON b.medicine_id = m.medicine_id
    LEFT JOIN users u ON sm.performed_by = u.user_id
  `;

  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`sm.branch_id = ?`);
    params.push(branchId);
  }
  if (batchId) {
    conditions.push(`sm.batch_id = ?`);
    params.push(batchId);
  }
  if (medicineId) {
    conditions.push(`m.medicine_id = ?`);
    params.push(medicineId);
  }
  if (movementType) {
    conditions.push(`sm.movement_type = ?`);
    params.push(movementType);
  }

  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }

  sql += ` ORDER BY sm.movement_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const lockInventoryRow = async (conn, branchId, batchId) => {
  const [rows] = await conn.execute(
    `SELECT inventory_id, branch_id, batch_id, quantity, reserved_quantity
     FROM inventory
     WHERE branch_id = ? AND batch_id = ?
     FOR UPDATE`,
    [branchId, batchId],
  );
  return rows[0] || null;
};

const upsertInventoryDelta = async (conn, branchId, batchId, delta) => {
  if (Number(delta) < 0) {
    await conn.execute(
      `UPDATE inventory
       SET quantity = quantity + ?
       WHERE branch_id = ? AND batch_id = ?`,
      [delta, branchId, batchId],
    );
    return;
  }

  await conn.execute(
    `INSERT INTO inventory (branch_id, batch_id, quantity, reserved_quantity)
     VALUES (?, ?, ?, 0)
     ON DUPLICATE KEY UPDATE quantity = quantity + ?`,
    [branchId, batchId, delta, delta],
  );
};

const insertStockMovement = async (
  conn,
  { branch_id, batch_id, movement_type, quantity, reference_type, reference_id, performed_by, notes },
) => {
  const [result] = await conn.execute(
    `INSERT INTO stock_movements
       (branch_id, batch_id, movement_type, quantity, reference_type, reference_id, performed_by, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      branch_id,
      batch_id,
      movement_type,
      quantity,
      reference_type ?? null,
      reference_id ?? null,
      performed_by ?? null,
      notes ?? null,
    ],
  );
  return result.insertId;
};

const findScraps = async ({ branchId, reason, limit = 100 } = {}) => {
  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`s.branch_id = ?`);
    params.push(branchId);
  }
  if (reason) {
    conditions.push(`s.reason = ?`);
    params.push(reason);
  }

  let sql = `
    SELECT
      s.scrap_id,
      s.branch_id,
      br.branch_name,
      s.batch_id,
      b.batch_number,
      b.expiry_date,
      m.medicine_id,
      m.medicine_name,
      s.quantity,
      s.unit_cost,
      s.total_loss,
      s.reason,
      s.notes,
      s.movement_id,
      s.performed_by,
      u.full_name AS performed_by_name,
      s.created_at
    FROM inventory_scraps s
    INNER JOIN branches br ON br.branch_id = s.branch_id
    INNER JOIN batches b ON b.batch_id = s.batch_id
    INNER JOIN medicines m ON m.medicine_id = b.medicine_id
    LEFT JOIN users u ON u.user_id = s.performed_by
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY s.scrap_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const insertScrap = async (
  conn,
  { branch_id, batch_id, quantity, unit_cost, total_loss, reason, notes, performed_by },
) => {
  const [result] = await conn.execute(
    `INSERT INTO inventory_scraps
       (branch_id, batch_id, quantity, unit_cost, total_loss, reason, notes, movement_id, performed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    [branch_id, batch_id, quantity, unit_cost, total_loss, reason, notes ?? null, performed_by],
  );
  return result.insertId;
};

const updateScrapMovementId = async (conn, scrapId, movementId) => {
  await conn.execute(
    `UPDATE inventory_scraps SET movement_id = ? WHERE scrap_id = ?`,
    [movementId, scrapId],
  );
};

const findCycleCounts = async ({ branchId, limit = 100 } = {}) => {
  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`cc.branch_id = ?`);
    params.push(branchId);
  }

  let sql = `
    SELECT
      cc.count_id,
      cc.branch_id,
      br.branch_name,
      cc.status,
      cc.total_items,
      cc.total_variance_units,
      cc.total_variance_value,
      cc.notes,
      cc.performed_by,
      u.full_name AS performed_by_name,
      cc.applied_at,
      cc.created_at
    FROM cycle_counts cc
    INNER JOIN branches br ON br.branch_id = cc.branch_id
    LEFT JOIN users u ON u.user_id = cc.performed_by
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY cc.count_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [counts] = await pool.execute(sql, params);
  if (counts.length === 0) return [];

  const countIds = counts.map((c) => c.count_id);
  const placeholders = countIds.map(() => "?").join(",");
  const [items] = await pool.execute(
    `SELECT
       cci.count_item_id,
       cci.count_id,
       cci.batch_id,
       b.batch_number,
       b.expiry_date,
       m.medicine_id,
       m.medicine_name,
       cci.system_quantity,
       cci.counted_quantity,
       cci.variance_quantity,
       cci.unit_cost,
       cci.variance_value,
       cci.movement_id,
       cci.notes
     FROM cycle_count_items cci
     INNER JOIN batches b ON b.batch_id = cci.batch_id
     INNER JOIN medicines m ON m.medicine_id = b.medicine_id
     WHERE cci.count_id IN (${placeholders})
     ORDER BY cci.count_item_id ASC`,
    countIds,
  );

  const itemsByCount = new Map();
  for (const item of items) {
    const key = Number(item.count_id);
    if (!itemsByCount.has(key)) itemsByCount.set(key, []);
    itemsByCount.get(key).push({
      ...item,
      system_quantity: Number(item.system_quantity),
      counted_quantity: Number(item.counted_quantity),
      variance_quantity: Number(item.variance_quantity),
      unit_cost: Number(item.unit_cost),
      variance_value: Number(item.variance_value),
    });
  }

  return counts.map((c) => ({
    ...c,
    total_items: Number(c.total_items),
    total_variance_units: Number(c.total_variance_units),
    total_variance_value: Number(c.total_variance_value),
    items: itemsByCount.get(Number(c.count_id)) || [],
  }));
};

const insertCycleCount = async (
  conn,
  { branch_id, status, total_items, total_variance_units, total_variance_value, notes, performed_by },
) => {
  const [result] = await conn.execute(
    `INSERT INTO cycle_counts
       (branch_id, status, total_items, total_variance_units, total_variance_value, notes, performed_by, applied_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
    [branch_id, status, total_items, total_variance_units, total_variance_value, notes ?? null, performed_by],
  );
  return result.insertId;
};

const insertCycleCountItem = async (
  conn,
  {
    count_id,
    batch_id,
    system_quantity,
    counted_quantity,
    variance_quantity,
    unit_cost,
    variance_value,
    movement_id,
    notes,
  },
) => {
  const [result] = await conn.execute(
    `INSERT INTO cycle_count_items
       (count_id, batch_id, system_quantity, counted_quantity, variance_quantity, unit_cost, variance_value, movement_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      count_id,
      batch_id,
      system_quantity,
      counted_quantity,
      variance_quantity,
      unit_cost,
      variance_value,
      movement_id ?? null,
      notes ?? null,
    ],
  );
  return result.insertId;
};

const findOrderpoints = async ({ branchId = null, medicineId = null } = {}) => {
  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`op.branch_id = ?`);
    params.push(branchId);
  }
  if (medicineId) {
    conditions.push(`op.medicine_id = ?`);
    params.push(medicineId);
  }

  let sql = `
    SELECT
      op.orderpoint_id,
      op.branch_id,
      br.branch_name,
      op.medicine_id,
      m.medicine_name,
      m.unit,
      m.minimum_stock AS global_minimum_stock,
      op.min_quantity,
      op.max_quantity,
      op.order_multiple,
      op.lead_time_days,
      op.is_active,
      op.updated_by,
      u.full_name AS updated_by_name,
      op.updated_at
    FROM branch_orderpoints op
    INNER JOIN branches br ON br.branch_id = op.branch_id
    INNER JOIN medicines m ON m.medicine_id = op.medicine_id
    LEFT JOIN users u ON u.user_id = op.updated_by
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY br.branch_name ASC, m.medicine_name ASC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findOrderpointById = async (orderpointId) => {
  const [rows] = await pool.execute(
    `SELECT * FROM branch_orderpoints WHERE orderpoint_id = ? LIMIT 1`,
    [orderpointId],
  );
  return rows[0] || null;
};

const upsertOrderpoint = async ({
  branch_id,
  medicine_id,
  min_quantity,
  max_quantity,
  order_multiple,
  lead_time_days,
  is_active,
  updated_by,
}) => {
  await pool.execute(
    `INSERT INTO branch_orderpoints
       (branch_id, medicine_id, min_quantity, max_quantity, order_multiple, lead_time_days, is_active, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       min_quantity = VALUES(min_quantity),
       max_quantity = VALUES(max_quantity),
       order_multiple = VALUES(order_multiple),
       lead_time_days = VALUES(lead_time_days),
       is_active = VALUES(is_active),
       updated_by = VALUES(updated_by)`,
    [
      branch_id,
      medicine_id,
      min_quantity,
      max_quantity,
      order_multiple,
      lead_time_days,
      is_active ? 1 : 0,
      updated_by,
    ],
  );
  const [rows] = await pool.execute(
    `SELECT
       op.*, br.branch_name, m.medicine_name, m.unit
     FROM branch_orderpoints op
     INNER JOIN branches br ON br.branch_id = op.branch_id
     INNER JOIN medicines m ON m.medicine_id = op.medicine_id
     WHERE op.branch_id = ? AND op.medicine_id = ?
     LIMIT 1`,
    [branch_id, medicine_id],
  );
  return rows[0] || null;
};

const deleteOrderpoint = async (orderpointId) => {
  const [result] = await pool.execute(
    `DELETE FROM branch_orderpoints WHERE orderpoint_id = ?`,
    [orderpointId],
  );
  return result.affectedRows;
};

const findBranchLocations = async ({ branchId = null } = {}) => {
  const conditions = [];
  const params = [];
  if (branchId) {
    conditions.push(`bl.branch_id = ?`);
    params.push(branchId);
  }
  let sql = `
    SELECT
      bl.location_id,
      bl.branch_id,
      br.branch_name,
      bl.location_code,
      bl.location_name,
      bl.location_type,
      bl.temperature_range,
      bl.is_sellable,
      bl.is_default,
      bl.is_active,
      bl.created_at,
      COALESCE(SUM(ils.quantity), 0) AS total_units,
      COUNT(DISTINCT CASE WHEN ils.quantity > 0 THEN ils.batch_id END) AS batch_count
    FROM branch_locations bl
    INNER JOIN branches br ON br.branch_id = bl.branch_id
    LEFT JOIN inventory_location_stock ils ON ils.location_id = bl.location_id
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` GROUP BY bl.location_id ORDER BY bl.branch_id ASC, bl.is_default DESC, bl.location_id ASC`;
  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findBranchLocationById = async (locationId) => {
  const [rows] = await pool.execute(
    `SELECT * FROM branch_locations WHERE location_id = ? LIMIT 1`,
    [locationId],
  );
  return rows[0] || null;
};

const clearDefaultLocationTx = async (conn, branchId) => {
  await conn.execute(
    `UPDATE branch_locations SET is_default = FALSE WHERE branch_id = ?`,
    [branchId],
  );
};

const createBranchLocationTx = async (
  conn,
  { branch_id, location_code, location_name, location_type, temperature_range, is_sellable, is_default },
) => {
  const [result] = await conn.execute(
    `INSERT INTO branch_locations
       (branch_id, location_code, location_name, location_type, temperature_range, is_sellable, is_default, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
    [
      branch_id,
      location_code,
      location_name,
      location_type,
      temperature_range ?? null,
      is_sellable ? 1 : 0,
      is_default ? 1 : 0,
    ],
  );
  return result.insertId;
};

const findLocationStock = async ({ branchId = null, locationId = null, batchId = null } = {}) => {
  const conditions = [`ils.quantity > 0`];
  const params = [];
  if (branchId) {
    conditions.push(`ils.branch_id = ?`);
    params.push(branchId);
  }
  if (locationId) {
    conditions.push(`ils.location_id = ?`);
    params.push(locationId);
  }
  if (batchId) {
    conditions.push(`ils.batch_id = ?`);
    params.push(batchId);
  }
  const sql = `
    SELECT
      ils.loc_stock_id,
      ils.branch_id,
      br.branch_name,
      ils.location_id,
      bl.location_code,
      bl.location_name,
      bl.location_type,
      bl.is_sellable,
      ils.batch_id,
      b.batch_number,
      b.expiry_date,
      m.medicine_id,
      m.medicine_name,
      ils.quantity,
      ils.updated_at
    FROM inventory_location_stock ils
    INNER JOIN branches br ON br.branch_id = ils.branch_id
    INNER JOIN branch_locations bl ON bl.location_id = ils.location_id
    INNER JOIN batches b ON b.batch_id = ils.batch_id
    INNER JOIN medicines m ON m.medicine_id = b.medicine_id
    WHERE ${conditions.join(" AND ")}
    ORDER BY ils.branch_id ASC, bl.location_name ASC, b.expiry_date ASC
  `;
  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findLocationMoves = async ({ branchId = null, limit = 100 } = {}) => {
  const conditions = [];
  const params = [];
  if (branchId) {
    conditions.push(`lt.branch_id = ?`);
    params.push(branchId);
  }
  let sql = `
    SELECT
      lt.move_id,
      lt.branch_id,
      br.branch_name,
      lt.batch_id,
      b.batch_number,
      m.medicine_id,
      m.medicine_name,
      lt.from_location_id,
      fl.location_name AS from_location_name,
      lt.to_location_id,
      tl.location_name AS to_location_name,
      tl.location_type AS to_location_type,
      lt.quantity,
      lt.notes,
      lt.performed_by,
      u.full_name AS performed_by_name,
      lt.created_at
    FROM location_transfers lt
    INNER JOIN branches br ON br.branch_id = lt.branch_id
    INNER JOIN batches b ON b.batch_id = lt.batch_id
    INNER JOIN medicines m ON m.medicine_id = b.medicine_id
    LEFT JOIN branch_locations fl ON fl.location_id = lt.from_location_id
    INNER JOIN branch_locations tl ON tl.location_id = lt.to_location_id
    LEFT JOIN users u ON u.user_id = lt.performed_by
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY lt.move_id DESC LIMIT ?`;
  params.push(Number(limit));
  const [rows] = await pool.execute(sql, params);
  return rows;
};

const lockLocationStockRow = async (conn, locationId, batchId) => {
  const [rows] = await conn.execute(
    `SELECT loc_stock_id, branch_id, location_id, batch_id, quantity
     FROM inventory_location_stock
     WHERE location_id = ? AND batch_id = ?
     FOR UPDATE`,
    [locationId, batchId],
  );
  return rows[0] || null;
};

const getAllocatedSumForBatchTx = async (conn, branchId, batchId) => {
  const [rows] = await conn.execute(
    `SELECT COALESCE(SUM(quantity), 0) AS total_allocated
     FROM inventory_location_stock
     WHERE branch_id = ? AND batch_id = ?
     FOR UPDATE`,
    [branchId, batchId],
  );
  return Number(rows?.[0]?.total_allocated || 0);
};

const upsertLocationStockDeltaTx = async (conn, branchId, locationId, batchId, delta) => {
  if (Number(delta) < 0) {
    await conn.execute(
      `UPDATE inventory_location_stock
       SET quantity = quantity + ?
       WHERE location_id = ? AND batch_id = ?`,
      [delta, locationId, batchId],
    );
    return;
  }
  await conn.execute(
    `INSERT INTO inventory_location_stock (branch_id, location_id, batch_id, quantity)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE quantity = quantity + ?`,
    [branchId, locationId, batchId, delta, delta],
  );
};

const insertLocationTransferTx = async (
  conn,
  { branch_id, batch_id, from_location_id, to_location_id, quantity, notes, performed_by },
) => {
  const [result] = await conn.execute(
    `INSERT INTO location_transfers
       (branch_id, batch_id, from_location_id, to_location_id, quantity, notes, performed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [branch_id, batch_id, from_location_id ?? null, to_location_id, quantity, notes ?? null, performed_by],
  );
  return result.insertId;
};

const reconcileSellableLocationsTx = async (
  conn,
  branchId,
  batchId,
  newTotalQty = null,
  { includeNonSellable = false, preferNonSellableFirst = false } = {},
) => {
  if (!conn || typeof conn.execute !== "function") return;
  try {
    let targetTotal = newTotalQty;
    if (targetTotal === null || targetTotal === undefined) {
      const [invRows] = await conn.execute(
        `SELECT quantity FROM inventory WHERE branch_id = ? AND batch_id = ? LIMIT 1`,
        [branchId, batchId],
      );
      targetTotal = Number(invRows?.[0]?.quantity ?? 0);
    }
    targetTotal = Math.max(0, Number(targetTotal));

    const orderBy = preferNonSellableFirst
      ? `ORDER BY bl.is_sellable ASC, bl.is_default DESC, ils.quantity DESC, ils.location_id ASC`
      : `ORDER BY bl.is_sellable DESC, bl.is_default DESC, ils.quantity DESC, ils.location_id ASC`;

    const [locRows] = await conn.execute(
      `SELECT ils.loc_stock_id, ils.location_id, ils.quantity, bl.is_sellable, bl.is_default
       FROM inventory_location_stock ils
       INNER JOIN branch_locations bl
         ON bl.branch_id = ils.branch_id AND bl.location_id = ils.location_id
       WHERE ils.branch_id = ? AND ils.batch_id = ? AND ils.quantity > 0
       ${orderBy}
       FOR UPDATE`,
      [branchId, batchId],
    );
    if (!Array.isArray(locRows) || locRows.length === 0) return;

    const totalAllocated = locRows.reduce((sum, r) => sum + Number(r.quantity || 0), 0);
    let excess = totalAllocated - targetTotal;
    if (excess <= 0) return;

    // For customer sales & inter-branch transfers, deduct ONLY from sellable locations (never drain Quarantine).
    // For scrap, supplier returns, cycle counts & adjustments, allow deducting Quarantine first when requested.
    for (const row of locRows) {
      if (excess <= 0) break;
      if (!includeNonSellable && !row.is_sellable) continue;
      const take = Math.min(excess, Number(row.quantity || 0));
      if (take <= 0) continue;
      await conn.execute(
        `UPDATE inventory_location_stock
         SET quantity = quantity - ?
         WHERE loc_stock_id = ?`,
        [take, row.loc_stock_id],
      );
      excess -= take;
    }
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) return;
    throw err;
  }
};

/**
 * M7.1: Distributor return-window batches (default 90-180 days until expiry).
 */
const findReturnWindowBatches = async ({ branchId = null, minDays = 90, maxDays = 180, limit = 200 } = {}) => {
  const conditions = [
    `i.quantity > 0`,
    `DATEDIFF(b.expiry_date, CURDATE()) BETWEEN ? AND ?`,
  ];
  const params = [Number(minDays), Number(maxDays)];
  if (branchId) {
    conditions.push(`i.branch_id = ?`);
    params.push(branchId);
  }
  params.push(Number(limit));

  const [rows] = await pool.execute(
    `SELECT
       i.inventory_id,
       i.branch_id,
       br.branch_name,
       b.batch_id,
       b.batch_number,
       b.expiry_date,
       DATEDIFF(b.expiry_date, CURDATE()) AS days_left,
       m.medicine_id,
       m.medicine_name,
       m.unit,
       i.quantity,
       i.reserved_quantity,
       b.purchase_price,
       b.selling_price,
       ROUND(i.quantity * b.purchase_price, 2) AS tied_capital
     FROM inventory i
     INNER JOIN branches br ON br.branch_id = i.branch_id AND br.is_active = TRUE
     INNER JOIN batches b ON b.batch_id = i.batch_id
     INNER JOIN medicines m ON m.medicine_id = b.medicine_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY days_left ASC, tied_capital DESC
     LIMIT ?`,
    params,
  );

  return rows.map((r) => ({
    inventory_id: r.inventory_id,
    branch_id: r.branch_id,
    branchId: r.branch_id,
    branch_name: r.branch_name,
    branchName: r.branch_name,
    batch_id: r.batch_id,
    batchId: r.batch_id,
    batch_number: r.batch_number,
    batchNumber: r.batch_number,
    expiry_date: r.expiry_date,
    expiryDate: r.expiry_date,
    days_left: Number(r.days_left),
    daysLeft: Number(r.days_left),
    medicine_id: r.medicine_id,
    medicineId: r.medicine_id,
    medicine_name: r.medicine_name,
    medicineName: r.medicine_name,
    unit: r.unit,
    quantity: Number(r.quantity || 0),
    reserved_quantity: Number(r.reserved_quantity || 0),
    purchase_price: Number(r.purchase_price || 0),
    purchasePrice: Number(r.purchase_price || 0),
    selling_price: Number(r.selling_price || 0),
    sellingPrice: Number(r.selling_price || 0),
    tied_capital: Number(r.tied_capital || 0),
    tiedCapital: Number(r.tied_capital || 0),
  }));
};

/**
 * M7.1: Dead / non-moving stock (in-stock batches with no sale movement in the last `idleDays`).
 */
const findDeadStockItems = async ({ branchId = null, idleDays = 90, limit = 50, offset = 0 } = {}) => {
  const safeIdleDays = Number.isInteger(Number(idleDays)) && Number(idleDays) > 0 ? Number(idleDays) : 90;
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const conditions = [`i.quantity > 0`, `b.expiry_date > CURDATE()`];
  const params = [safeIdleDays];
  if (branchId) {
    conditions.push(`i.branch_id = ?`);
    params.push(branchId);
  }
  params.push(safeIdleDays, safeLimit, safeOffset);

  const [rows] = await pool.execute(
    `SELECT
       i.inventory_id,
       i.branch_id,
       br.branch_name,
       b.batch_id,
       b.batch_number,
       b.expiry_date,
       DATEDIFF(b.expiry_date, CURDATE()) AS days_left,
       m.medicine_id,
       m.medicine_name,
       m.unit,
       i.quantity,
       b.purchase_price,
       b.selling_price,
       ROUND(i.quantity * b.purchase_price, 2) AS tied_capital,
       COALESCE(DATEDIFF(CURDATE(), ls.last_sale_date), ?) AS days_idle
     FROM inventory i
     INNER JOIN branches br ON br.branch_id = i.branch_id AND br.is_active = TRUE
     INNER JOIN batches b ON b.batch_id = i.batch_id
     INNER JOIN medicines m ON m.medicine_id = b.medicine_id
     LEFT JOIN (
       SELECT sm.branch_id, sb.medicine_id, MAX(sm.created_at) AS last_sale_date
       FROM stock_movements sm
       INNER JOIN batches sb ON sb.batch_id = sm.batch_id
       WHERE sm.movement_type = 'sale'
       GROUP BY sm.branch_id, sb.medicine_id
     ) ls ON ls.branch_id = i.branch_id AND ls.medicine_id = m.medicine_id
     WHERE ${conditions.join(" AND ")}
       AND (ls.last_sale_date IS NULL OR ls.last_sale_date < DATE_SUB(CURDATE(), INTERVAL ? DAY))
     ORDER BY tied_capital DESC, days_idle DESC
     LIMIT ? OFFSET ?`,
    params,
  );

  return rows.map((r) => ({
    inventory_id: r.inventory_id,
    branch_id: r.branch_id,
    branchId: r.branch_id,
    branch_name: r.branch_name,
    branchName: r.branch_name,
    batch_id: r.batch_id,
    batchId: r.batch_id,
    batch_number: r.batch_number,
    batchNumber: r.batch_number,
    expiry_date: r.expiry_date,
    expiryDate: r.expiry_date,
    days_left: Number(r.days_left),
    daysLeft: Number(r.days_left),
    days_idle: Number(r.days_idle || idleDays),
    daysIdle: Number(r.days_idle || idleDays),
    medicine_id: r.medicine_id,
    medicineId: r.medicine_id,
    medicine_name: r.medicine_name,
    medicineName: r.medicine_name,
    unit: r.unit,
    quantity: Number(r.quantity || 0),
    purchase_price: Number(r.purchase_price || 0),
    purchasePrice: Number(r.purchase_price || 0),
    selling_price: Number(r.selling_price || 0),
    sellingPrice: Number(r.selling_price || 0),
    tied_capital: Number(r.tied_capital || 0),
    tiedCapital: Number(r.tied_capital || 0),
  }));
};

/**
 * M7.1: Blind Cycle Count Class-A task list (top N highest-value stocked batches).
 * SECURITY: Deliberately omits `quantity` / `system_quantity` so staff perform a true blind count.
 */
const findBlindCycleCountClassATasks = async ({ branchId, limit = 50 }) => {
  const [rows] = await pool.execute(
    `SELECT
       i.branch_id,
       br.branch_name,
       b.batch_id,
       b.batch_number,
       b.expiry_date,
       m.medicine_id,
       m.medicine_name,
       m.barcode,
       m.unit
     FROM inventory i
     INNER JOIN branches br ON br.branch_id = i.branch_id
     INNER JOIN batches b ON b.batch_id = i.batch_id
     INNER JOIN medicines m ON m.medicine_id = b.medicine_id
     WHERE i.branch_id = ?
       AND i.quantity > 0
     ORDER BY (i.quantity * GREATEST(b.purchase_price, b.selling_price, 1)) DESC
     LIMIT ?`,
    [branchId, Number(limit)],
  );

  return rows.map((r) => ({
    branch_id: r.branch_id,
    branch_name: r.branch_name,
    batch_id: r.batch_id,
    batch_number: r.batch_number,
    expiry_date: r.expiry_date,
    medicine_id: r.medicine_id,
    medicine_name: r.medicine_name,
    barcode: r.barcode || null,
    unit: r.unit,
    abc_class: "A",
  }));
};

module.exports = {
  findInventory,
  findMovements,
  lockInventoryRow,
  upsertInventoryDelta,
  insertStockMovement,
  findScraps,
  insertScrap,
  updateScrapMovementId,
  findCycleCounts,
  insertCycleCount,
  insertCycleCountItem,
  findOrderpoints,
  findOrderpointById,
  upsertOrderpoint,
  deleteOrderpoint,
  findBranchLocations,
  findBranchLocationById,
  clearDefaultLocationTx,
  createBranchLocationTx,
  findLocationStock,
  findLocationMoves,
  lockLocationStockRow,
  getAllocatedSumForBatchTx,
  upsertLocationStockDeltaTx,
  insertLocationTransferTx,
  reconcileSellableLocationsTx,
  findReturnWindowBatches,
  findDeadStockItems,
  findBlindCycleCountClassATasks,
};
