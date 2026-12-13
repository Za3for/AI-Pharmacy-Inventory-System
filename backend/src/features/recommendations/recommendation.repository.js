const pool = require("../../config/db");

const findAll = async ({ branchId = null, type = null, status = null } = {}) => {
  let sql = `
    SELECT
      r.recommendation_id,
      r.recommendation_type,
      r.target_branch_id,
      tb.branch_name AS target_branch_name,
      r.source_branch_id,
      sb.branch_name AS source_branch_name,
      r.medicine_id,
      m.medicine_name,
      m.unit,
      r.recommended_quantity,
      r.estimated_daily_demand,
      r.current_stock_snapshot,
      r.confidence_score,
      r.reason,
      r.validation_notes,
      r.agent_name,
      r.status,
      r.reviewed_by,
      ru.full_name AS reviewed_by_name,
      r.reviewed_at,
      r.executed_entity_type,
      r.executed_entity_id,
      r.created_at
    FROM ai_recommendations r
    INNER JOIN branches tb ON r.target_branch_id = tb.branch_id
    LEFT JOIN branches sb ON r.source_branch_id = sb.branch_id
    INNER JOIN medicines m ON r.medicine_id = m.medicine_id
    LEFT JOIN users ru ON r.reviewed_by = ru.user_id
  `;

  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`(r.target_branch_id = ? OR r.source_branch_id = ?)`);
    params.push(branchId, branchId);
  }
  if (type) {
    conditions.push(`r.recommendation_type = ?`);
    params.push(type);
  }
  if (status) {
    conditions.push(`r.status = ?`);
    params.push(status);
  }

  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }

  sql += ` ORDER BY r.recommendation_id DESC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findById = async (recommendationId, executor = pool) => {
  const [rows] = await executor.execute(
    `SELECT
       r.recommendation_id,
       r.recommendation_type,
       r.target_branch_id,
       tb.branch_name AS target_branch_name,
       r.source_branch_id,
       sb.branch_name AS source_branch_name,
       r.medicine_id,
       m.medicine_name,
       m.unit,
       r.recommended_quantity,
       r.estimated_daily_demand,
       r.current_stock_snapshot,
       r.confidence_score,
       r.reason,
       r.validation_notes,
       r.agent_name,
       r.status,
       r.reviewed_by,
       ru.full_name AS reviewed_by_name,
       r.reviewed_at,
       r.executed_entity_type,
       r.executed_entity_id,
       r.created_at
     FROM ai_recommendations r
     INNER JOIN branches tb ON r.target_branch_id = tb.branch_id
     LEFT JOIN branches sb ON r.source_branch_id = sb.branch_id
     INNER JOIN medicines m ON r.medicine_id = m.medicine_id
     LEFT JOIN users ru ON r.reviewed_by = ru.user_id
     WHERE r.recommendation_id = ?
     LIMIT 1`,
    [recommendationId],
  );
  return rows[0] || null;
};

const lockForUpdate = async (conn, recommendationId) => {
  const [rows] = await conn.execute(
    `SELECT *
     FROM ai_recommendations
     WHERE recommendation_id = ?
     FOR UPDATE`,
    [recommendationId],
  );
  return rows[0] || null;
};

const createRecommendation = async (data, executor = pool) => {
  const [result] = await executor.execute(
    `INSERT INTO ai_recommendations (
       recommendation_type,
       target_branch_id,
       source_branch_id,
       medicine_id,
       recommended_quantity,
       estimated_daily_demand,
       current_stock_snapshot,
       confidence_score,
       reason,
       validation_notes,
       agent_name,
       status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [
      data.recommendation_type,
      data.target_branch_id,
      data.source_branch_id ?? null,
      data.medicine_id,
      data.recommended_quantity,
      data.estimated_daily_demand ?? 0,
      data.current_stock_snapshot ?? 0,
      data.confidence_score ?? null,
      data.reason,
      data.validation_notes ?? null,
      data.agent_name || "Agent 3 - Validation",
    ],
  );
  return result.insertId;
};

const markExecuted = async (
  conn,
  recommendationId,
  { reviewedBy, entityType, entityId },
) => {
  await conn.execute(
    `UPDATE ai_recommendations
     SET status = 'executed',
         reviewed_by = ?,
         reviewed_at = NOW(),
         executed_entity_type = ?,
         executed_entity_id = ?
     WHERE recommendation_id = ?`,
    [reviewedBy, entityType, entityId, recommendationId],
  );
};

const markReviewedStatus = async (conn, recommendationId, { status, reviewedBy, validationNotesAppend = null }) => {
  if (validationNotesAppend) {
    await conn.execute(
      `UPDATE ai_recommendations
       SET status = ?,
           reviewed_by = ?,
           reviewed_at = NOW(),
           validation_notes = TRIM(CONCAT(COALESCE(validation_notes, ''), ' ', ?))
       WHERE recommendation_id = ?`,
      [status, reviewedBy, validationNotesAppend, recommendationId],
    );
    return;
  }
  await conn.execute(
    `UPDATE ai_recommendations
     SET status = ?,
         reviewed_by = ?,
         reviewed_at = NOW()
     WHERE recommendation_id = ?`,
    [status, reviewedBy, recommendationId],
  );
};

module.exports = {
  findAll,
  findById,
  lockForUpdate,
  createRecommendation,
  markExecuted,
  markReviewedStatus,
};
