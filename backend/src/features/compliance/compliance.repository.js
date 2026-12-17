const crypto = require("crypto");
const pool = require("../../config/db");

const ignoreMissingTable = (err) => err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146;

const buildEtaQrPayload = ({ uuid, branchId, totalAmount, receiptType = "SALE", issuedAt }) =>
  `ETA|v1|${uuid}|BR:${branchId}|${receiptType}|EGP:${Number(totalAmount || 0).toFixed(2)}|${issuedAt}`;

const enqueueEtaReceiptTx = async (
  conn,
  { branch_id, sale_id = null, receipt_type = "SALE", total_amount = 0 },
) => {
  const receiptUuid = crypto.randomUUID();
  const issuedAt = new Date().toISOString();
  const qrPayload = buildEtaQrPayload({
    uuid: receiptUuid,
    branchId: branch_id,
    totalAmount: total_amount,
    receiptType: receipt_type,
    issuedAt,
  });

  try {
    const [result] = await conn.execute(
      `INSERT INTO eta_receipts_queue (
         branch_id, sale_id, receipt_uuid, receipt_type, total_amount, qr_payload, status
       )
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
      [branch_id, sale_id, receiptUuid, receipt_type, Number(total_amount || 0), qrPayload],
    );
    return {
      queue_id: result.insertId,
      receipt_uuid: receiptUuid,
      qr_payload: qrPayload,
      status: "pending",
    };
  } catch (err) {
    if (ignoreMissingTable(err)) {
      return { queue_id: null, receipt_uuid: receiptUuid, qr_payload: qrPayload, status: "pending" };
    }
    throw err;
  }
};

const createInsuranceClaimTx = async (
  conn,
  {
    branch_id,
    sale_id = null,
    insurer_name = "Medical Insurance",
    policy_number = null,
    copay_amount = 0,
    claim_amount = 0,
    notes = null,
  },
) => {
  try {
    const [result] = await conn.execute(
      `INSERT INTO insurance_claims (
         branch_id, sale_id, insurer_name, policy_number, copay_amount, claim_amount, status, notes
       )
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [branch_id, sale_id, insurer_name, policy_number, copay_amount, claim_amount, notes],
    );
    return result.insertId;
  } catch (err) {
    if (ignoreMissingTable(err)) return null;
    throw err;
  }
};

const createDeliveryCustodyTx = async (
  conn,
  { branch_id, sale_id = null, rider_name = "Delivery Rider", cod_amount = 0, notes = null },
) => {
  const deliveryCode = `DLV-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  try {
    const [result] = await conn.execute(
      `INSERT INTO delivery_custody (
         branch_id, sale_id, rider_name, delivery_code, cod_amount, status, notes
       )
       VALUES (?, ?, ?, ?, ?, 'out_for_delivery', ?)`,
      [branch_id, sale_id, rider_name, deliveryCode, cod_amount, notes],
    );
    return { custody_id: result.insertId, delivery_code: deliveryCode };
  } catch (err) {
    if (ignoreMissingTable(err)) return { custody_id: null, delivery_code: deliveryCode };
    throw err;
  }
};

const findEtaQueue = async ({ branchId = null, limit = 100 } = {}) => {
  const params = [];
  const where = branchId ? "WHERE q.branch_id = ?" : "";
  if (branchId) params.push(branchId);
  params.push(Number(limit));

  const [rows] = await pool.execute(
    `SELECT q.queue_id, q.queue_id AS id, q.branch_id, br.branch_name, q.sale_id,
            q.receipt_uuid, q.receipt_type, q.total_amount, q.qr_payload,
            q.status, q.retry_count, q.last_error, q.created_at, q.updated_at
     FROM eta_receipts_queue q
     INNER JOIN branches br ON br.branch_id = q.branch_id
     ${where}
     ORDER BY q.queue_id DESC
     LIMIT ?`,
    params,
  );
  return rows.map((r) => ({ ...r, total_amount: Number(r.total_amount || 0), retry_count: Number(r.retry_count || 0) }));
};

const findEtaQueueById = async (queueId) => {
  const [rows] = await pool.execute(
    `SELECT * FROM eta_receipts_queue WHERE queue_id = ? LIMIT 1`,
    [queueId],
  );
  return rows[0] || null;
};

const markEtaReceiptRetried = async (queueId) => {
  const [result] = await pool.execute(
    `UPDATE eta_receipts_queue
     SET status = 'submitted', retry_count = retry_count + 1, last_error = NULL
     WHERE queue_id = ?
       AND status IN ('pending', 'failed')`,
    [queueId],
  );
  return result.affectedRows;
};

const findDeliverySettlements = async ({ branchId = null, limit = 100 } = {}) => {
  const params = [];
  const where = branchId ? "WHERE d.branch_id = ?" : "";
  if (branchId) params.push(branchId);
  params.push(Number(limit));

  const [rows] = await pool.execute(
    `SELECT d.custody_id, d.custody_id AS id, d.branch_id, br.branch_name, d.sale_id,
            d.rider_name, d.delivery_code, d.cod_amount, d.settled_amount,
            d.status, d.settled_at, d.notes, d.created_at
     FROM delivery_custody d
     INNER JOIN branches br ON br.branch_id = d.branch_id
     ${where}
     ORDER BY d.custody_id DESC
     LIMIT ?`,
    params,
  );
  return rows.map((r) => ({
    ...r,
    cod_amount: Number(r.cod_amount || 0),
    settled_amount: Number(r.settled_amount || 0),
  }));
};

const findDeliveryById = async (custodyId) => {
  const [rows] = await pool.execute(
    `SELECT * FROM delivery_custody WHERE custody_id = ? LIMIT 1`,
    [custodyId],
  );
  return rows[0] || null;
};

const settleDelivery = async (custodyId, { settledAmount, settledBy, notes = null }, executor = pool) => {
  const [result] = await executor.execute(
    `UPDATE delivery_custody
     SET status = 'settled', settled_amount = ?, settled_by = ?, settled_at = NOW(),
         notes = COALESCE(?, notes)
     WHERE custody_id = ?
       AND status <> 'settled'`,
    [settledAmount, settledBy, notes, custodyId],
  );
  return result.affectedRows;
};

const findInsuranceClaimsAging = async ({ branchId = null, limit = 100 } = {}) => {
  const params = [];
  const where = branchId ? "WHERE c.branch_id = ?" : "";
  if (branchId) params.push(branchId);
  params.push(Number(limit));

  const [rows] = await pool.execute(
    `SELECT c.claim_id, c.claim_id AS id, c.branch_id, br.branch_name, c.sale_id,
            c.insurer_name, c.policy_number, c.copay_amount, c.claim_amount, c.collected_amount,
            c.status, c.collected_at, c.notes, c.created_at,
            DATEDIFF(CURDATE(), DATE(c.created_at)) AS aging_days
     FROM insurance_claims c
     INNER JOIN branches br ON br.branch_id = c.branch_id
     ${where}
     ORDER BY CASE WHEN c.status = 'collected' THEN 1 ELSE 0 END ASC, aging_days DESC, c.claim_id DESC
     LIMIT ?`,
    params,
  );
  return rows.map((r) => {
    const agingDays = Math.max(0, Number(r.aging_days || 0));
    const bucket = agingDays > 60 ? "60+ days" : agingDays > 30 ? "31-60 days" : "0-30 days";
    return {
      ...r,
      copay_amount: Number(r.copay_amount || 0),
      claim_amount: Number(r.claim_amount || 0),
      collected_amount: Number(r.collected_amount || 0),
      aging_days: agingDays,
      aging_bucket: bucket,
    };
  });
};

const findInsuranceClaimById = async (claimId) => {
  const [rows] = await pool.execute(
    `SELECT * FROM insurance_claims WHERE claim_id = ? LIMIT 1`,
    [claimId],
  );
  return rows[0] || null;
};

const collectInsuranceClaim = async (claimId, { collectedAmount, collectedBy, notes = null }) => {
  const [result] = await pool.execute(
    `UPDATE insurance_claims
     SET status = 'collected', collected_amount = ?, collected_by = ?, collected_at = NOW(),
         notes = COALESCE(?, notes)
     WHERE claim_id = ?
       AND status <> 'collected'`,
    [collectedAmount, collectedBy, notes, claimId],
  );
  return result.affectedRows;
};

module.exports = {
  buildEtaQrPayload,
  enqueueEtaReceiptTx,
  createInsuranceClaimTx,
  createDeliveryCustodyTx,
  findEtaQueue,
  findEtaQueueById,
  markEtaReceiptRetried,
  findDeliverySettlements,
  findDeliveryById,
  settleDelivery,
  findInsuranceClaimsAging,
  findInsuranceClaimById,
  collectInsuranceClaim,
};
