const AppError = require("../../shared/errors/app-error");
const { isPlainObject, parsePositiveInt } = require("../../shared/utils/validators");

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const isValidDateString = (value) => {
  if (typeof value !== "string" || !DATE_REGEX.test(value.trim())) {
    return false;
  }
  const date = new Date(`${value.trim()}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value.trim());
};

const parseNonNegativeNumber = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Number(value.toFixed(2));
};

const parseNonNegativeInt = (value) => {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
};

const validateCategoryPayload = (isUpdate) => (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = {};

  if (!isUpdate || Object.prototype.hasOwnProperty.call(req.body, "category_name")) {
    if (typeof req.body.category_name !== "string" || req.body.category_name.trim().length < 2) {
      errors.push("category_name must be at least 2 characters.");
    } else if (req.body.category_name.trim().length > 100) {
      errors.push("category_name must not exceed 100 characters.");
    } else {
      sanitized.category_name = req.body.category_name.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "description")) {
    if (req.body.description === null || req.body.description === "") {
      sanitized.description = null;
    } else if (typeof req.body.description !== "string" || req.body.description.trim().length > 255) {
      errors.push("description must be a string of at most 255 characters.");
    } else {
      sanitized.description = req.body.description.trim();
    }
  }

  if (isUpdate && Object.keys(sanitized).length === 0 && errors.length === 0) {
    errors.push("At least one updatable field is required.");
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateGetMedicinesQuery = (req, res, next) => {
  const { search, category_id, category_name, barcode, is_active, page, limit } = req.query;
  const filters = { page: 1, limit: 100 };

  if (typeof search === "string" && search.trim()) {
    filters.search = search.trim();
  }

  if (typeof barcode === "string" && barcode.trim()) {
    filters.barcode = barcode.trim();
  }

  if (typeof category_name === "string" && category_name.trim()) {
    filters.categoryName = category_name.trim();
  }

  if (category_id !== undefined && category_id !== "") {
    const parsedCat = parsePositiveInt(category_id);
    if (!parsedCat) {
      return next(new AppError("Invalid category_id query parameter.", 400));
    }
    filters.categoryId = parsedCat;
  }

  if (is_active !== undefined && is_active !== "") {
    if (typeof is_active !== "string") {
      return next(new AppError("Invalid is_active query parameter.", 400));
    }
    const norm = is_active.trim().toLowerCase();
    if (norm === "true" || norm === "1") filters.isActive = true;
    else if (norm === "false" || norm === "0") filters.isActive = false;
    else return next(new AppError("Invalid is_active query parameter.", 400));
  }

  if (page !== undefined && page !== "") {
    const parsedPage = parsePositiveInt(page);
    if (!parsedPage) {
      return next(new AppError("page must be a positive integer.", 400));
    }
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

const validateMedicinePayload = (isUpdate) => (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = {};

  if (!isUpdate || Object.prototype.hasOwnProperty.call(req.body, "medicine_name")) {
    if (typeof req.body.medicine_name !== "string" || req.body.medicine_name.trim().length < 2) {
      errors.push("medicine_name must be at least 2 characters.");
    } else if (req.body.medicine_name.trim().length > 200) {
      errors.push("medicine_name must not exceed 200 characters.");
    } else {
      sanitized.medicine_name = req.body.medicine_name.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "category_id")) {
    if (req.body.category_id === null) {
      sanitized.category_id = null;
    } else {
      const catId = parsePositiveInt(req.body.category_id);
      if (!catId) errors.push("A valid positive category_id is required.");
      else sanitized.category_id = catId;
    }
  }

  for (const [field, maxLen] of [
    ["generic_name", 200],
    ["barcode", 100],
    ["manufacturer", 150],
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

  if (Object.prototype.hasOwnProperty.call(req.body, "unit")) {
    if (typeof req.body.unit !== "string" || !req.body.unit.trim() || req.body.unit.trim().length > 50) {
      errors.push("unit must be a non-empty string up to 50 characters.");
    } else {
      sanitized.unit = req.body.unit.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "minimum_stock")) {
    const minStock = parseNonNegativeInt(req.body.minimum_stock);
    if (minStock === null) {
      errors.push("minimum_stock must be a non-negative integer.");
    } else {
      sanitized.minimum_stock = minStock;
    }
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "removal_days_before_expiry")) {
    const remDays = parseNonNegativeInt(req.body.removal_days_before_expiry);
    if (remDays === null || remDays > 365) {
      errors.push("removal_days_before_expiry must be an integer between 0 and 365.");
    } else {
      sanitized.removal_days_before_expiry = remDays;
    }
  }

  if (isUpdate && Object.keys(sanitized).length === 0 && errors.length === 0) {
    errors.push("At least one updatable medicine field is required.");
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateUpdateMedicineStatus = (req, res, next) => {
  if (!isPlainObject(req.body) || typeof req.body.is_active !== "boolean") {
    return next(new AppError("Validation failed", 400, ["is_active must be a boolean value."]));
  }
  req.body = { is_active: req.body.is_active };
  return next();
};

const validateGetBatchesQuery = (req, res, next) => {
  const { medicine_id, expiring_before, include_expired } = req.query;
  const filters = { includeExpired: true };

  if (medicine_id !== undefined && medicine_id !== "") {
    const parsedMed = parsePositiveInt(medicine_id);
    if (!parsedMed) return next(new AppError("Invalid medicine_id query parameter.", 400));
    filters.medicineId = parsedMed;
  }

  if (expiring_before !== undefined && expiring_before !== "") {
    if (!isValidDateString(expiring_before)) {
      return next(new AppError("expiring_before must be a valid YYYY-MM-DD date.", 400));
    }
    filters.expiringBefore = expiring_before.trim();
  }

  if (include_expired !== undefined && include_expired !== "") {
    const norm = String(include_expired).trim().toLowerCase();
    if (norm === "false" || norm === "0") filters.includeExpired = false;
    else if (norm === "true" || norm === "1") filters.includeExpired = true;
    else return next(new AppError("Invalid include_expired query parameter.", 400));
  }

  req.validatedQuery = filters;
  return next();
};

const validateCreateBatch = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const medicineId = parsePositiveInt(req.body.medicine_id);
  if (!medicineId) errors.push("A valid medicine_id is required.");

  let batchNumber = "";
  if (typeof req.body.batch_number !== "string" || !req.body.batch_number.trim()) {
    errors.push("batch_number is required.");
  } else if (req.body.batch_number.trim().length > 100) {
    errors.push("batch_number must not exceed 100 characters.");
  } else {
    batchNumber = req.body.batch_number.trim();
  }

  let expiryDate = "";
  if (!isValidDateString(req.body.expiry_date)) {
    errors.push("expiry_date must be a valid YYYY-MM-DD date.");
  } else {
    expiryDate = req.body.expiry_date.trim();
  }

  const purchasePrice =
    req.body.purchase_price === undefined
      ? 0
      : parseNonNegativeNumber(req.body.purchase_price);
  if (purchasePrice === null) {
    errors.push("purchase_price must be a non-negative number.");
  }

  const sellingPrice =
    req.body.selling_price === undefined
      ? null
      : parseNonNegativeNumber(req.body.selling_price);
  if (sellingPrice === null || sellingPrice <= 0) {
    errors.push("selling_price is required and must be greater than 0.");
  }

  let removalDate = null;
  if (req.body.removal_date !== undefined && req.body.removal_date !== null && req.body.removal_date !== "") {
    if (!isValidDateString(req.body.removal_date)) {
      errors.push("removal_date must be a valid YYYY-MM-DD date.");
    } else if (expiryDate && req.body.removal_date.trim() > expiryDate) {
      errors.push("removal_date cannot be after expiry_date.");
    } else {
      removalDate = req.body.removal_date.trim();
    }
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = {
    medicine_id: medicineId,
    batch_number: batchNumber,
    expiry_date: expiryDate,
    removal_date: removalDate,
    purchase_price: purchasePrice,
    selling_price: sellingPrice,
  };
  return next();
};

const validateUpdateBatch = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = {};

  if (Object.prototype.hasOwnProperty.call(req.body, "expiry_date")) {
    if (!isValidDateString(req.body.expiry_date)) {
      errors.push("expiry_date must be a valid YYYY-MM-DD date.");
    } else {
      sanitized.expiry_date = req.body.expiry_date.trim();
    }
  }

  for (const field of ["purchase_price", "selling_price"]) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) {
      const price = parseNonNegativeNumber(req.body[field]);
      if (price === null || (field === "selling_price" && price <= 0)) {
        errors.push(
          field === "selling_price"
            ? "selling_price must be greater than 0."
            : `${field} must be a non-negative number.`,
        );
      } else {
        sanitized[field] = price;
      }
    }
  }

  if (Object.keys(sanitized).length === 0 && errors.length === 0) {
    errors.push("At least one updatable batch field is required.");
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateCreateUom = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }
  const errors = [];
  const sanitized = {};

  if (typeof req.body.uom_name !== "string" || !req.body.uom_name.trim() || req.body.uom_name.trim().length > 50) {
    errors.push("uom_name must be a non-empty string up to 50 characters.");
  } else {
    sanitized.uom_name = req.body.uom_name.trim();
  }

  const factor = Number(req.body.conversion_factor);
  if (!Number.isFinite(factor) || factor <= 0 || factor > 100000) {
    errors.push("conversion_factor must be a positive number.");
  } else {
    sanitized.conversion_factor = Number(factor.toFixed(4));
  }

  if (req.body.barcode !== undefined && req.body.barcode !== null && req.body.barcode !== "") {
    if (typeof req.body.barcode !== "string" || req.body.barcode.trim().length > 100) {
      errors.push("barcode must be a string up to 100 characters.");
    } else {
      sanitized.barcode = req.body.barcode.trim();
    }
  } else {
    sanitized.barcode = null;
  }

  sanitized.is_purchase_default = Boolean(req.body.is_purchase_default);
  sanitized.is_sale_default = Boolean(req.body.is_sale_default);

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

module.exports = {
  isValidDateString,
  parseNonNegativeNumber,
  validateCreateCategory: validateCategoryPayload(false),
  validateUpdateCategory: validateCategoryPayload(true),
  validateGetMedicinesQuery,
  validateCreateMedicine: validateMedicinePayload(false),
  validateUpdateMedicine: validateMedicinePayload(true),
  validateUpdateMedicineStatus,
  validateGetBatchesQuery,
  validateCreateBatch,
  validateUpdateBatch,
  validateCreateUom,
};
