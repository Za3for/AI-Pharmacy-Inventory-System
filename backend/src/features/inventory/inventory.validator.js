const AppError = require("../../shared/errors/app-error");
const { isPlainObject, parsePositiveInt } = require("../../shared/utils/validators");

const ALLOWED_MOVEMENT_TYPES = [
  "purchase",
  "transfer_in",
  "transfer_out",
  "sale",
  "adjustment",
  "return",
  "scrap",
  "supplier_return",
  "adjustment_in",
  "adjustment_out",
];

const ALLOWED_SCRAP_REASONS = [
  "expired",
  "damaged",
  "recalled",
  "contaminated",
  "other",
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

  const { search, page, limit } = req.query;
  if (search !== undefined && String(search).trim() !== "") {
    filters.search = String(search).trim().slice(0, 100);
  }
  if (page !== undefined && page !== "") {
    const parsedPage = parsePositiveInt(page);
    if (!parsedPage) return next(new AppError("Invalid page query parameter.", 400));
    filters.page = parsedPage;
  }
  if (limit !== undefined && limit !== "") {
    const parsedLimit = parsePositiveInt(limit);
    if (!parsedLimit || parsedLimit > 500) {
      return next(new AppError("limit must be an integer between 1 and 500.", 400));
    }
    filters.limit = parsedLimit;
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

const validateGetScrapsQuery = (req, res, next) => {
  const { branch_id, reason, limit } = req.query;
  const filters = { limit: 100 };

  if (branch_id !== undefined && branch_id !== "") {
    const parsed = parsePositiveInt(branch_id);
    if (!parsed) return next(new AppError("Invalid branch_id query parameter.", 400));
    filters.branchId = parsed;
  }

  if (reason !== undefined && reason !== "") {
    const norm = String(reason).trim().toLowerCase();
    if (!ALLOWED_SCRAP_REASONS.includes(norm)) {
      return next(new AppError("Invalid reason query parameter.", 400));
    }
    filters.reason = norm;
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

const validateCreateScrap = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = {};

  if (req.body.branch_id !== undefined && req.body.branch_id !== "") {
    const branchId = parsePositiveInt(req.body.branch_id);
    if (!branchId) errors.push("A valid branch_id is required.");
    else sanitized.branch_id = branchId;
  }

  const batchId = parsePositiveInt(req.body.batch_id);
  if (!batchId) errors.push("A valid batch_id is required.");
  else sanitized.batch_id = batchId;

  const quantity = parsePositiveInt(req.body.quantity);
  if (!quantity) errors.push("quantity must be a positive integer.");
  else sanitized.quantity = quantity;

  const reason = typeof req.body.reason === "string" ? req.body.reason.trim().toLowerCase() : "expired";
  if (!ALLOWED_SCRAP_REASONS.includes(reason)) {
    errors.push(`reason must be one of: ${ALLOWED_SCRAP_REASONS.join(", ")}.`);
  } else {
    sanitized.reason = reason;
  }

  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 500) {
      errors.push("notes must be a string up to 500 characters.");
    } else {
      sanitized.notes = req.body.notes.trim() || null;
    }
  } else {
    sanitized.notes = null;
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateGetCycleCountsQuery = (req, res, next) => {
  const { branch_id, limit } = req.query;
  const filters = { limit: 100 };

  if (branch_id !== undefined && branch_id !== "") {
    const parsed = parsePositiveInt(branch_id);
    if (!parsed) return next(new AppError("Invalid branch_id query parameter.", 400));
    filters.branchId = parsed;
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

const validateCreateCycleCount = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = { items: [] };

  if (req.body.branch_id !== undefined && req.body.branch_id !== "") {
    const branchId = parsePositiveInt(req.body.branch_id);
    if (!branchId) errors.push("A valid branch_id is required.");
    else sanitized.branch_id = branchId;
  }

  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 500) {
      errors.push("notes must be a string up to 500 characters.");
    } else {
      sanitized.notes = req.body.notes.trim() || null;
    }
  } else {
    sanitized.notes = null;
  }

  if (!Array.isArray(req.body.items) || req.body.items.length === 0) {
    errors.push("items must be a non-empty array.");
  } else if (req.body.items.length > 200) {
    errors.push("items cannot exceed 200 entries per cycle count.");
  } else {
    const seen = new Set();
    req.body.items.forEach((raw, idx) => {
      if (!isPlainObject(raw)) {
        errors.push(`items[${idx}] must be an object.`);
        return;
      }
      const batchId = parsePositiveInt(raw.batch_id);
      if (!batchId) {
        errors.push(`items[${idx}].batch_id must be a positive integer.`);
        return;
      }
      if (seen.has(batchId)) {
        errors.push(`Duplicate batch_id ${batchId} in cycle count items.`);
        return;
      }
      seen.add(batchId);

      const countedRaw = Number(raw.counted_quantity);
      if (!Number.isSafeInteger(countedRaw) || countedRaw < 0) {
        errors.push(`items[${idx}].counted_quantity must be a non-negative integer.`);
        return;
      }

      let itemNotes = null;
      if (raw.notes !== undefined && raw.notes !== null) {
        if (typeof raw.notes !== "string" || raw.notes.trim().length > 255) {
          errors.push(`items[${idx}].notes must be a string up to 255 characters.`);
          return;
        }
        itemNotes = raw.notes.trim() || null;
      }

      sanitized.items.push({
        batch_id: batchId,
        counted_quantity: countedRaw,
        notes: itemNotes,
      });
    });
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateGetOrderpointsQuery = (req, res, next) => {
  const { branch_id, medicine_id } = req.query;
  const filters = {};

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

  req.validatedQuery = filters;
  return next();
};

const validateUpsertOrderpoint = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = {};

  if (req.body.branch_id !== undefined && req.body.branch_id !== "") {
    const branchId = parsePositiveInt(req.body.branch_id);
    if (!branchId) errors.push("A valid branch_id is required.");
    else sanitized.branch_id = branchId;
  }

  const medicineId = parsePositiveInt(req.body.medicine_id);
  if (!medicineId) errors.push("A valid medicine_id is required.");
  else sanitized.medicine_id = medicineId;

  const minQty = Number(req.body.min_quantity);
  if (!Number.isSafeInteger(minQty) || minQty < 0) {
    errors.push("min_quantity must be a non-negative integer.");
  } else {
    sanitized.min_quantity = minQty;
  }

  const maxQty = req.body.max_quantity !== undefined ? Number(req.body.max_quantity) : 0;
  if (!Number.isSafeInteger(maxQty) || maxQty < 0) {
    errors.push("max_quantity must be a non-negative integer.");
  } else if (maxQty > 0 && Number.isSafeInteger(minQty) && maxQty < minQty) {
    errors.push("max_quantity must be 0 or greater than or equal to min_quantity.");
  } else {
    sanitized.max_quantity = maxQty;
  }

  const multiple = req.body.order_multiple !== undefined ? Number(req.body.order_multiple) : 1;
  if (!Number.isSafeInteger(multiple) || multiple < 1) {
    errors.push("order_multiple must be an integer >= 1.");
  } else {
    sanitized.order_multiple = multiple;
  }

  const leadDays = req.body.lead_time_days !== undefined ? Number(req.body.lead_time_days) : 3;
  if (!Number.isSafeInteger(leadDays) || leadDays < 0 || leadDays > 365) {
    errors.push("lead_time_days must be an integer between 0 and 365.");
  } else {
    sanitized.lead_time_days = leadDays;
  }

  sanitized.is_active = req.body.is_active === undefined ? true : Boolean(req.body.is_active);

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const ALLOWED_LOCATION_TYPES = ["shelf", "fridge", "vault", "quarantine", "storage"];

const validateGetLocationsQuery = (req, res, next) => {
  const { branch_id, location_id, batch_id, limit } = req.query;
  const filters = { limit: 100 };

  for (const [raw, key, label] of [
    [branch_id, "branchId", "branch_id"],
    [location_id, "locationId", "location_id"],
    [batch_id, "batchId", "batch_id"],
  ]) {
    if (raw !== undefined && raw !== "") {
      const parsed = parsePositiveInt(raw);
      if (!parsed) return next(new AppError(`Invalid ${label} query parameter.`, 400));
      filters[key] = parsed;
    }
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

const validateCreateLocation = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }
  const errors = [];
  const sanitized = {};

  if (req.body.branch_id !== undefined && req.body.branch_id !== "") {
    const bId = parsePositiveInt(req.body.branch_id);
    if (!bId) errors.push("A valid branch_id is required.");
    else sanitized.branch_id = bId;
  }

  if (typeof req.body.location_code !== "string" || !req.body.location_code.trim() || req.body.location_code.trim().length > 40) {
    errors.push("location_code is required (up to 40 characters).");
  } else {
    sanitized.location_code = req.body.location_code.trim().toUpperCase();
  }

  if (typeof req.body.location_name !== "string" || req.body.location_name.trim().length < 2 || req.body.location_name.trim().length > 120) {
    errors.push("location_name must be between 2 and 120 characters.");
  } else {
    sanitized.location_name = req.body.location_name.trim();
  }

  const locType = typeof req.body.location_type === "string" ? req.body.location_type.trim().toLowerCase() : "shelf";
  if (!ALLOWED_LOCATION_TYPES.includes(locType)) {
    errors.push(`location_type must be one of: ${ALLOWED_LOCATION_TYPES.join(", ")}.`);
  } else {
    sanitized.location_type = locType;
  }

  if (req.body.temperature_range !== undefined && req.body.temperature_range !== null && req.body.temperature_range !== "") {
    if (typeof req.body.temperature_range !== "string" || req.body.temperature_range.trim().length > 40) {
      errors.push("temperature_range must be a string up to 40 characters.");
    } else {
      sanitized.temperature_range = req.body.temperature_range.trim();
    }
  } else {
    sanitized.temperature_range = null;
  }

  sanitized.is_sellable = locType === "quarantine" ? false : (req.body.is_sellable === undefined ? true : Boolean(req.body.is_sellable));
  sanitized.is_default = Boolean(req.body.is_default);

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }
  req.body = sanitized;
  return next();
};

const validateMoveLocationStock = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }
  const errors = [];
  const sanitized = {};

  if (req.body.branch_id !== undefined && req.body.branch_id !== "") {
    const bId = parsePositiveInt(req.body.branch_id);
    if (!bId) errors.push("A valid branch_id is required.");
    else sanitized.branch_id = bId;
  }

  const batchId = parsePositiveInt(req.body.batch_id);
  if (!batchId) errors.push("A valid batch_id is required.");
  else sanitized.batch_id = batchId;

  if (req.body.from_location_id !== undefined && req.body.from_location_id !== null && req.body.from_location_id !== "") {
    const fromId = parsePositiveInt(req.body.from_location_id);
    if (!fromId) errors.push("from_location_id must be a positive integer.");
    else sanitized.from_location_id = fromId;
  } else {
    sanitized.from_location_id = null;
  }

  const toId = parsePositiveInt(req.body.to_location_id);
  if (!toId) errors.push("A valid to_location_id is required.");
  else sanitized.to_location_id = toId;

  if (sanitized.from_location_id && sanitized.to_location_id && sanitized.from_location_id === sanitized.to_location_id) {
    errors.push("from_location_id and to_location_id must be different.");
  }

  const qty = parsePositiveInt(req.body.quantity);
  if (!qty) errors.push("quantity must be a positive integer.");
  else sanitized.quantity = qty;

  if (req.body.notes !== undefined && req.body.notes !== null && req.body.notes !== "") {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 255) {
      errors.push("notes must be a string up to 255 characters.");
    } else {
      sanitized.notes = req.body.notes.trim();
    }
  } else {
    sanitized.notes = null;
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
  validateGetScrapsQuery,
  validateCreateScrap,
  validateGetCycleCountsQuery,
  validateCreateCycleCount,
  validateGetOrderpointsQuery,
  validateUpsertOrderpoint,
  validateGetLocationsQuery,
  validateCreateLocation,
  validateMoveLocationStock,
};
