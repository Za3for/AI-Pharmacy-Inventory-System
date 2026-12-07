const AppError = require("../../shared/errors/app-error");
const { isPlainObject, parsePositiveInt } = require("../../shared/utils/validators");
const { isValidDateString } = require("../products/product.validator");

const validateGetSalesQuery = (req, res, next) => {
  const { branch_id, type, from, to, limit } = req.query;
  const filters = { limit: 100 };

  if (branch_id !== undefined && branch_id !== "") {
    const parsed = parsePositiveInt(branch_id);
    if (!parsed) return next(new AppError("Invalid branch_id query parameter.", 400));
    filters.branchId = parsed;
  }

  if (type !== undefined && type !== "") {
    const norm = String(type).trim().toLowerCase();
    if (!["sale", "return"].includes(norm)) {
      return next(new AppError("type must be 'sale' or 'return'.", 400));
    }
    filters.type = norm;
  }

  if (from !== undefined && from !== "") {
    if (!isValidDateString(from)) return next(new AppError("from must be YYYY-MM-DD.", 400));
    filters.from = from.trim();
  }

  if (to !== undefined && to !== "") {
    if (!isValidDateString(to)) return next(new AppError("to must be YYYY-MM-DD.", 400));
    filters.to = to.trim();
  }

  if (filters.from && filters.to && filters.from > filters.to) {
    return next(new AppError("'from' date cannot be after 'to' date.", 400));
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

const validateCreateSale = (req, res, next) => {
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

  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 500) {
      errors.push("notes must be a string up to 500 characters.");
    } else {
      sanitized.notes = req.body.notes.trim();
    }
  }

  if (!Array.isArray(req.body.items) || req.body.items.length === 0) {
    errors.push("items must be a non-empty array.");
  } else {
    sanitized.items = req.body.items.map((item, idx) => {
      if (!isPlainObject(item)) {
        errors.push(`items[${idx}] must be an object.`);
        return null;
      }

      const medId = parsePositiveInt(item.medicine_id);
      const qty = parsePositiveInt(item.quantity);
      let batchId = null;

      if (!medId) errors.push(`items[${idx}].medicine_id must be a positive integer.`);
      if (!qty) errors.push(`items[${idx}].quantity must be a positive integer.`);

      if (item.batch_id !== undefined && item.batch_id !== null) {
        batchId = parsePositiveInt(item.batch_id);
        if (!batchId) errors.push(`items[${idx}].batch_id must be a positive integer.`);
      }

      return {
        medicine_id: medId,
        quantity: qty,
        ...(batchId && { batch_id: batchId }),
      };
    });
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateSaleReturn = (req, res, next) => {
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

  const qty = parsePositiveInt(req.body.quantity);
  if (!qty) errors.push("quantity must be a positive integer.");
  else sanitized.quantity = qty;

  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 500) {
      errors.push("notes must be a string up to 500 characters.");
    } else {
      sanitized.notes = req.body.notes.trim();
    }
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

module.exports = {
  validateGetSalesQuery,
  validateCreateSale,
  validateSaleReturn,
};
