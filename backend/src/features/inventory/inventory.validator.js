const AppError = require("../../shared/errors/app-error");
const { isPlainObject, parsePositiveInt } = require("../../shared/utils/validators");

const ALLOWED_MOVEMENT_TYPES = [
  "purchase",
  "transfer_in",
  "transfer_out",
  "sale",
  "adjustment",
  "return",
];

const validateGetInventoryQuery = (req, res, next) => {
  const { branch_id, medicine_id, expiring_within_days, include_expired, low_stock } =
    req.query;
  const filters = { includeExpired: true, lowStockOnly: false };

  if (branch_id !== undefined && branch_id !== "") {
    const parsed = parsePositiveInt(branch_id);
    if (!parsed) return next(new AppError("Invalid branch_id query parameter.", 400));
    filters.branchId = parsed;
  }

  if (medicine_id !== undefined && medicine_id !== "") {
    const parsed = parsePositiveInt(medicine_id);
    if (!parsed) return next(new AppError("Invalid medicine_id query parameter.", 400));
    filters.medicineId = parsed;
  }

  if (expiring_within_days !== undefined && expiring_within_days !== "") {
    const parsed = parsePositiveInt(expiring_within_days);
    if (!parsed) {
      return next(new AppError("expiring_within_days must be a positive integer.", 400));
    }
    filters.expiringWithinDays = parsed;
  }

  if (include_expired !== undefined && include_expired !== "") {
    const norm = String(include_expired).trim().toLowerCase();
    if (norm === "false" || norm === "0") filters.includeExpired = false;
    else if (norm === "true" || norm === "1") filters.includeExpired = true;
    else return next(new AppError("Invalid include_expired query parameter.", 400));
  }

  if (low_stock !== undefined && low_stock !== "") {
    const norm = String(low_stock).trim().toLowerCase();
    if (norm === "true" || norm === "1") filters.lowStockOnly = true;
    else if (norm === "false" || norm === "0") filters.lowStockOnly = false;
    else return next(new AppError("Invalid low_stock query parameter.", 400));
  }

  req.validatedQuery = filters;
  return next();
};

const validateGetMovementsQuery = (req, res, next) => {
  const { branch_id, batch_id, medicine_id, movement_type, limit } = req.query;
  const filters = { limit: 100 };

  for (const [raw, key, label] of [
    [branch_id, "branchId", "branch_id"],
    [batch_id, "batchId", "batch_id"],
    [medicine_id, "medicineId", "medicine_id"],
  ]) {
    if (raw !== undefined && raw !== "") {
      const parsed = parsePositiveInt(raw);
      if (!parsed) return next(new AppError(`Invalid ${label} query parameter.`, 400));
      filters[key] = parsed;
    }
  }

  if (movement_type !== undefined && movement_type !== "") {
    const norm = String(movement_type).trim().toLowerCase();
    if (!ALLOWED_MOVEMENT_TYPES.includes(norm)) {
      return next(new AppError("Invalid movement_type query parameter.", 400));
    }
    filters.movementType = norm;
  }

  if (limit !== undefined && limit !== "") {
    const parsedLimit = parsePositiveInt(limit);
    if (!parsedLimit || parsedLimit > 500) {
      return next(new AppError("limit must be between 1 and 500.", 400));
    }
    filters.limit = parsedLimit;
  }

  req.validatedQuery = filters;
  return next();
};

const validateAdjustInventory = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = {};

  if (req.body.branch_id !== undefined) {
    const branchId = parsePositiveInt(req.body.branch_id);
    if (!branchId) errors.push("A valid branch_id is required.");
    else sanitized.branch_id = branchId;
  }

  const batchId = parsePositiveInt(req.body.batch_id);
  if (!batchId) errors.push("A valid batch_id is required.");
  else sanitized.batch_id = batchId;

  if (
    typeof req.body.delta !== "number" ||
    !Number.isSafeInteger(req.body.delta) ||
    req.body.delta === 0
  ) {
    errors.push("delta must be a non-zero integer.");
  } else {
    sanitized.delta = req.body.delta;
  }

  if (typeof req.body.reason !== "string" || req.body.reason.trim().length < 3) {
    errors.push("reason is required (at least 3 characters).");
  } else if (req.body.reason.trim().length > 500) {
    errors.push("reason must not exceed 500 characters.");
  } else {
    sanitized.reason = req.body.reason.trim();
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

module.exports = {
  validateGetInventoryQuery,
  validateGetMovementsQuery,
  validateAdjustInventory,
};
