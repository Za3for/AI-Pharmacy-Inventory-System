const pool = require("../../config/db");

const findOpenShiftByUser = async (userId, branchId = null, executor = pool) => {
  const params = [userId];
  let branchClause = "";
  if (branchId) {
    branchClause = "AND s.branch_id = ?";
    params.push(branchId);
  }
  const [rows] = await executor.execute(
    `SELECT s.shift_id, s.branch_id, br.branch_name, s.opened_by, s.opening_cash,
            s.status, s.notes, s.opened_at
     FROM shifts s
     INNER JOIN branches br ON br.branch_id = s.branch_id
     WHERE s.opened_by = ?
       AND s.status = 'open'
       ${branchClause}
     ORDER BY s.shift_id DESC
     LIMIT 1`,
    params,
  );
  return rows[0] || null;
};

const lockShiftForUpdate = async (conn, shiftId) => {
  const [rows] = await conn.execute(
    `SELECT shift_id, branch_id, opened_by, closed_by, opening_cash,
            expected_cash, actual_cash, variance, status, notes, opened_at, closed_at
     FROM shifts
     WHERE shift_id = ?
     FOR UPDATE`,
    [shiftId],
  );
  return rows[0] || null;
};

const lockLatestOpenShiftByUserForUpdate = async (conn, userId) => {
  const [rows] = await conn.execute(
    `SELECT shift_id, branch_id, opened_by, closed_by, opening_cash,
            expected_cash, actual_cash, variance, status, notes, opened_at, closed_at
     FROM shifts
     WHERE opened_by = ?
       AND status = 'open'
     ORDER BY shift_id DESC
     LIMIT 1
     FOR UPDATE`,
    [userId],
  );
  return rows[0] || null;
};

const createShiftTx = async (conn, { branch_id, opened_by, opening_cash, notes = null }) => {
  const [result] = await conn.execute(
    `INSERT INTO shifts (branch_id, opened_by, opening_cash, status, notes)
     VALUES (?, ?, ?, 'open', ?)`,
    [branch_id, opened_by, opening_cash, notes ?? null],
  );
  return result.insertId;
};

const insertCashLedgerEntryTx = async (
  conn,
  { shift_id, branch_id, entry_type, amount, reference_type = null, reference_id = null, notes = null, created_by = null },
) => {
  const [result] = await conn.execute(
    `INSERT INTO cash_ledger (
       shift_id, branch_id, entry_type, amount, reference_type, reference_id, notes, created_by
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [shift_id, branch_id, entry_type, amount, reference_type, reference_id, notes, created_by],
  );
  return result.insertId;
};

const lockUserForShiftOpenTx = async (conn, userId) => {
  await conn.execute(`SELECT user_id FROM users WHERE user_id = ? FOR UPDATE`, [userId]);
};

const recordShiftCashMovementIfOpenTx = async (
  conn,
  { branch_id, user_id, entry_type, amount, reference_type = null, reference_id = null, notes = null },
) => {
  try {
    const openShift = await lockLatestOpenShiftByUserForUpdate(conn, user_id);
    if (!openShift || Number(openShift.branch_id) !== Number(branch_id)) return null;
    return insertCashLedgerEntryTx(conn, {
      shift_id: openShift.shift_id,
      branch_id,
      entry_type,
      amount: Number(Number(amount || 0).toFixed(2)),
      reference_type,
      reference_id,
      notes,
      created_by: user_id,
    });
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) return null;
    throw err;
  }
};

/**
 * CRIT-05: Computes net drawer cash movements strictly from `cash_ledger` for the shift
 * (excludes card, insurance claims, and delivery COD so cashiers never face false shortages).
 */
const computeShiftNetCashMovementsTx = async (conn, { shiftId }) => {
  const [[row]] = await conn.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN entry_type = 'sale_cash' THEN amount ELSE 0 END), 0) AS cash_sales,
       COALESCE(SUM(CASE WHEN entry_type IN ('return_cash', 'petty_expense') THEN amount ELSE 0 END), 0) AS cash_returns
     FROM cash_ledger
     WHERE shift_id = ?`,
    [shiftId],
  );
  return {
    cash_sales: Number(row?.cash_sales || 0),
    cash_returns: Number(row?.cash_returns || 0),
  };
};

const closeShiftTx = async (
  conn,
  { shift_id, closed_by, expected_cash, actual_cash, variance, notes = null },
) => {
  await conn.execute(
    `UPDATE shifts
     SET status = 'closed',
         closed_by = ?,
         expected_cash = ?,
         actual_cash = ?,
         variance = ?,
         notes = COALESCE(?, notes),
         closed_at = NOW()
     WHERE shift_id = ?`,
    [closed_by, expected_cash, actual_cash, variance, notes ?? null, shift_id],
  );
};

const findShifts = async ({ branchId = null, status = null, limit = 50 } = {}) => {
  const conditions = [];
  const params = [];
  if (branchId) {
    conditions.push("s.branch_id = ?");
    params.push(branchId);
  }
  if (status) {
    conditions.push("s.status = ?");
    params.push(status);
  }
  const whereSql = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  params.push(Number(limit));

  const [rows] = await pool.execute(
    `SELECT s.shift_id, s.branch_id, br.branch_name,
            s.opened_by, ou.full_name AS opened_by_name,
            s.closed_by, cu.full_name AS closed_by_name,
            s.opening_cash, s.expected_cash, s.actual_cash, s.variance,
            s.status, s.notes, s.opened_at, s.closed_at
     FROM shifts s
     INNER JOIN branches br ON br.branch_id = s.branch_id
     INNER JOIN users ou ON ou.user_id = s.opened_by
     LEFT JOIN users cu ON cu.user_id = s.closed_by
     ${whereSql}
     ORDER BY s.shift_id DESC
     LIMIT ?`,
    params,
  );

  return rows.map((r) => ({
    ...r,
    opening_cash: Number(r.opening_cash || 0),
    expected_cash: r.expected_cash !== null ? Number(r.expected_cash) : null,
    actual_cash: r.actual_cash !== null ? Number(r.actual_cash) : null,
    variance: r.variance !== null ? Number(r.variance) : null,
  }));
};

module.exports = {
  findOpenShiftByUser,
  lockUserForShiftOpenTx,
  lockShiftForUpdate,
  lockLatestOpenShiftByUserForUpdate,
  createShiftTx,
  insertCashLedgerEntryTx,
  recordShiftCashMovementIfOpenTx,
  computeShiftNetCashMovementsTx,
  closeShiftTx,
  findShifts,
};
