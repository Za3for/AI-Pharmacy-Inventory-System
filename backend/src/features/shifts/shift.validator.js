const AppError = require("../../shared/errors/app-error");
const { isPlainObject, parsePositiveInt } = require("../../shared/utils/validators");
const { parseNonNegativeNumber } = require("../products/product.validator");

const validateOpenShift = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }
  const errors = [];
  const sanitized = {};

  if (req.body.branch_id !== undefined && req.body.branch_id !== null) {
    const branchId = parsePositiveInt(req.body.branch_id);
    if (!branchId) errors.push("A valid branch_id is required.");
    else sanitized.branch_id = branchId;
  }

  const openingCash = parseNonNegativeNumber(req.body.opening_cash ?? 0);
  if (openingCash === null) {
    errors.push("opening_cash must be a non-negative number.");
  } else {
    sanitized.opening_cash = Number(openingCash.toFixed(2));
  }

  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 500) {
      errors.push("notes must be a string up to 500 characters.");
    } else if (req.body.notes.trim()) {
      sanitized.notes = req.body.notes.trim();
    }
  }

  if (errors.length > 0) return next(new AppError("Validation failed", 400, errors));
  req.body = sanitized;
  return next();
};

const validateCloseShift = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }
  const errors = [];
  const sanitized = {};

  if (req.body.shift_id !== undefined && req.body.shift_id !== null) {
    const shiftId = parsePositiveInt(req.body.shift_id);
    if (!shiftId) errors.push("shift_id must be a positive integer.");
    else sanitized.shift_id = shiftId;
  }

  const actualCash = parseNonNegativeNumber(req.body.actual_cash);
  if (actualCash === null) {
    errors.push("actual_cash must be a non-negative number.");
  } else {
    sanitized.actual_cash = Number(actualCash.toFixed(2));
  }

  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 500) {
      errors.push("notes must be a string up to 500 characters.");
    } else if (req.body.notes.trim()) {
      sanitized.notes = req.body.notes.trim();
    }
  }

  if (errors.length > 0) return next(new AppError("Validation failed", 400, errors));
  req.body = sanitized;
  return next();
};

const validateListShiftsQuery = (req, res, next) => {
  const { branch_id, status, limit } = req.query;
  const filters = { limit: 50 };

  if (branch_id !== undefined && branch_id !== "") {
    const parsed = parsePositiveInt(branch_id);
    if (!parsed) return next(new AppError("Invalid branch_id query parameter.", 400));
    filters.branchId = parsed;
  }
  if (status !== undefined && status !== "") {
    const norm = String(status).trim().toLowerCase();
    if (!["open", "closed"].includes(norm)) {
      return next(new AppError("status must be 'open' or 'closed'.", 400));
    }
    filters.status = norm;
  }
  if (limit !== undefined && limit !== "") {
    const parsed = parsePositiveInt(limit);
    if (!parsed || parsed > 200) return next(new AppError("limit must be between 1 and 200.", 400));
    filters.limit = parsed;
  }

  req.validatedQuery = filters;
  return next();
};

module.exports = {
  validateOpenShift,
  validateCloseShift,
  validateListShiftsQuery,
};
