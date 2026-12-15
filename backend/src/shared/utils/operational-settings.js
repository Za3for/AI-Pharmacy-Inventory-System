const pool = require("../../config/db");

const CACHE_TTL_MS = 60_000;

const DEFAULT_OPERATIONAL_SETTINGS = Object.freeze({
  near_expiry_days: 30,
  surplus_multiplier: 2.0,
  shortage_threshold_ratio: 1.0,
  safety_stock_days: 7,
  cycle_cover_days: 14,
  retention_stock_days: 14,
  default_lead_time_days: 2,
  min_remaining_shelf_life_on_arrival_days: 30,
});

const POLICY_SETTING_KEYS = Object.freeze([
  "safety_stock_days",
  "cycle_cover_days",
  "retention_stock_days",
  "default_lead_time_days",
  "min_remaining_shelf_life_on_arrival_days",
]);

let cachedSettings = null;
let cachedAtMs = 0;

function invalidateOperationalSettingsCache() {
  cachedSettings = null;
  cachedAtMs = 0;
}

function parsePositiveNumber(raw, fallback, { integer = false, min = 0 } = {}) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min) return fallback;
  return integer ? Math.trunc(n) : n;
}

/**
 * Loads live operational settings from `monitoring_schedules` and `operational_settings`
 * with a 60s in-memory TTL cache and safe fallback when tables are absent.
 */
async function getOperationalSettings({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedSettings && now - cachedAtMs < CACHE_TTL_MS) {
    return { ...cachedSettings };
  }

  const resolved = { ...DEFAULT_OPERATIONAL_SETTINGS };

  try {
    const [rows] = await pool.execute(
      `SELECT near_expiry_days, surplus_multiplier, shortage_threshold_ratio
       FROM monitoring_schedules
       WHERE schedule_id = 1
       LIMIT 1`,
    );
    if (rows && rows.length > 0) {
      const r = rows[0];
      resolved.near_expiry_days = parsePositiveNumber(r.near_expiry_days, resolved.near_expiry_days, { integer: true, min: 1 });
      resolved.surplus_multiplier = parsePositiveNumber(r.surplus_multiplier, resolved.surplus_multiplier, { min: 1 });
      resolved.shortage_threshold_ratio = parsePositiveNumber(
        r.shortage_threshold_ratio,
        resolved.shortage_threshold_ratio,
        { min: 0.1 },
      );
    }
  } catch (err) {
    if (err?.code !== "ER_NO_SUCH_TABLE" && err?.errno !== 1146) {
      console.error("[operational-settings] Failed to read monitoring_schedules:", err?.message || err);
    }
  }

  try {
    const [kvRows] = await pool.execute(
      `SELECT setting_key, setting_value FROM operational_settings`,
    );
    for (const row of kvRows || []) {
      const key = String(row.setting_key || "").trim();
      if (!POLICY_SETTING_KEYS.includes(key)) continue;
      const minVal = key === "default_lead_time_days" || key === "retention_stock_days" ? 0 : 1;
      resolved[key] = parsePositiveNumber(row.setting_value, resolved[key], { integer: true, min: minVal });
    }
  } catch (err) {
    if (err?.code !== "ER_NO_SUCH_TABLE" && err?.errno !== 1146) {
      console.error("[operational-settings] Failed to read operational_settings:", err?.message || err);
    }
  }

  cachedSettings = resolved;
  cachedAtMs = now;
  return { ...resolved };
}

/**
 * Persists policy overrides to `operational_settings` and invalidates the cache.
 * Safe no-op (with warning) if migration 009 has not been applied yet.
 */
async function upsertOperationalSettings(updates, updatedBy = null) {
  const entries = [];
  for (const key of POLICY_SETTING_KEYS) {
    if (updates && updates[key] !== undefined && updates[key] !== null) {
      entries.push([key, String(updates[key])]);
    }
  }
  if (entries.length === 0) {
    invalidateOperationalSettingsCache();
    return;
  }

  try {
    for (const [key, value] of entries) {
      await pool.execute(
        `INSERT INTO operational_settings (setting_key, setting_value, updated_by)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           setting_value = VALUES(setting_value),
           updated_by = VALUES(updated_by)`,
        [key, value, updatedBy],
      );
    }
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) {
      console.warn("[operational-settings] operational_settings table missing; apply migration 009 to persist AI policy overrides.");
    } else {
      throw err;
    }
  } finally {
    invalidateOperationalSettingsCache();
  }
}

module.exports = {
  CACHE_TTL_MS,
  DEFAULT_OPERATIONAL_SETTINGS,
  POLICY_SETTING_KEYS,
  getOperationalSettings,
  upsertOperationalSettings,
  invalidateOperationalSettingsCache,
};
