const AppError = require("../../shared/errors/app-error");
const {
  isPlainObject,
  normalizeEmail,
  isValidEmail,
} = require("../../shared/utils/validators");

const validateGetSuppliersQuery = (req, res, next) => {
  const { search, is_active } = req.query;
  const filters = {};

  if (typeof search === "string" && search.trim()) {
    filters.search = search.trim();
  }

  if (is_active !== undefined && is_active !== "") {
    const norm = String(is_active).trim().toLowerCase();
    if (norm === "true" || norm === "1") filters.isActive = true;
    else if (norm === "false" || norm === "0") filters.isActive = false;
    else return next(new AppError("Invalid is_active query parameter.", 400));
  }

  req.validatedQuery = filters;
  return next();
};

const validateSupplierPayload = (isUpdate) => (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = {};

  if (!isUpdate || Object.prototype.hasOwnProperty.call(req.body, "supplier_name")) {
    if (typeof req.body.supplier_name !== "string" || req.body.supplier_name.trim().length < 2) {
      errors.push("supplier_name must be at least 2 characters.");
    } else if (req.body.supplier_name.trim().length > 150) {
      errors.push("supplier_name must not exceed 150 characters.");
    } else {
      sanitized.supplier_name = req.body.supplier_name.trim();
    }
  }

  for (const [field, maxLen] of [
    ["contact_person", 150],
    ["phone", 30],
    ["address", 255],
  ]) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) {
      if (req.body[field] === null || req.body[field] === "") {
        sanitized[field] = null;
      } else if (typeof req.body[field] !== "string" || req.body[field].trim().length > maxLen) {
        errors.push(`${field} must be a string up to ${maxLen} characters.`);
      } else {
        sanitized[field] = req.body[field].trim();
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "email")) {
    if (req.body.email === null || req.body.email === "") {
      sanitized.email = null;
    } else if (typeof req.body.email !== "string") {
      errors.push("email must be a string.");
    } else {
      const normalized = normalizeEmail(req.body.email);
      if (!isValidEmail(normalized)) {
        errors.push("A valid email address is required.");
      } else {
        sanitized.email = normalized;
      }
    }
  }

  if (isUpdate && Object.keys(sanitized).length === 0 && errors.length === 0) {
    errors.push("At least one updatable supplier field is required.");
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateUpdateSupplierStatus = (req, res, next) => {
  if (!isPlainObject(req.body) || typeof req.body.is_active !== "boolean") {
    return next(new AppError("Validation failed", 400, ["is_active must be a boolean value."]));
  }
  req.body = { is_active: req.body.is_active };
  return next();
};

module.exports = {
  validateGetSuppliersQuery,
  validateCreateSupplier: validateSupplierPayload(false),
  validateUpdateSupplier: validateSupplierPayload(true),
  validateUpdateSupplierStatus,
};
