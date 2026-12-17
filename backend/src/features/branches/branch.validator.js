const AppError = require("../../shared/errors/app-error");
const { isPlainObject } = require("../../shared/utils/validators");

const BRANCH_CODE_REGEX = /^[A-Z0-9_-]+$/;

const validateBranchFields = (body, { isUpdate = false } = {}) => {
  const errors = [];
  const sanitized = {};

  if (!isUpdate || Object.prototype.hasOwnProperty.call(body, "branch_name")) {
    if (typeof body.branch_name !== "string" || body.branch_name.trim().length < 2) {
      errors.push("branch_name must be at least 2 characters long.");
    } else if (body.branch_name.trim().length > 150) {
      errors.push("branch_name must not exceed 150 characters.");
    } else {
      sanitized.branch_name = body.branch_name.trim();
    }
  }

  if (!isUpdate || Object.prototype.hasOwnProperty.call(body, "branch_code")) {
    if (typeof body.branch_code !== "string" || !body.branch_code.trim()) {
      errors.push("branch_code is required.");
    } else {
      const code = body.branch_code.trim().toUpperCase();
      if (code.length < 2 || code.length > 30 || !BRANCH_CODE_REGEX.test(code)) {
        errors.push(
          "branch_code must be 2-30 characters of letters, numbers, '-' or '_'.",
        );
      } else {
        sanitized.branch_code = code;
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "address")) {
    if (body.address === null || body.address === "") {
      sanitized.address = null;
    } else if (typeof body.address !== "string") {
      errors.push("address must be a string.");
    } else if (body.address.trim().length > 255) {
      errors.push("address must not exceed 255 characters.");
    } else {
      sanitized.address = body.address.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "phone")) {
    if (body.phone === null || body.phone === "") {
      sanitized.phone = null;
    } else if (typeof body.phone !== "string") {
      errors.push("phone must be a string.");
    } else if (body.phone.trim().length > 30) {
      errors.push("phone must not exceed 30 characters.");
    } else {
      sanitized.phone = body.phone.trim();
    }
  }

  // M7.3: Multi-Entity legal / tax / ETA fields
  const optionalStrings = [
    ["tax_registration_no", 64],
    ["gln_code", 64],
    ["eta_pos_serial", 128],
    ["eta_client_id", 255],
    ["eta_client_secret", 512],
  ];
  for (const [field, maxLen] of optionalStrings) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      if (body[field] === null || body[field] === "") {
        sanitized[field] = null;
      } else if (typeof body[field] !== "string") {
        errors.push(`${field} must be a string.`);
      } else if (body[field].trim().length > maxLen) {
        errors.push(`${field} must not exceed ${maxLen} characters.`);
      } else {
        sanitized[field] = body[field].trim();
      }
    }
  }

  return { errors, sanitized };
};

const validateGetBranchesQuery = (req, res, next) => {
  const { is_active } = req.query;

  if (is_active === undefined || is_active === "") {
    req.validatedIsActive = null;
    return next();
  }

  if (typeof is_active !== "string") {
    return next(new AppError("Invalid is_active query parameter.", 400));
  }

  const normalized = is_active.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") {
    req.validatedIsActive = true;
    return next();
  }
  if (normalized === "false" || normalized === "0") {
    req.validatedIsActive = false;
    return next();
  }

  return next(new AppError("Invalid is_active query parameter.", 400));
};

const validateCreateBranch = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["Request body must be a JSON object."]),
    );
  }

  const { errors, sanitized } = validateBranchFields(req.body, { isUpdate: false });
  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateUpdateBranch = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["Request body must be a JSON object."]),
    );
  }

  const { errors, sanitized } = validateBranchFields(req.body, { isUpdate: true });
  if (Object.keys(sanitized).length === 0 && errors.length === 0) {
    errors.push("At least one updatable branch field is required.");
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateUpdateBranchStatus = (req, res, next) => {
  if (!isPlainObject(req.body) || typeof req.body.is_active !== "boolean") {
    return next(
      new AppError("Validation failed", 400, ["is_active must be a boolean value."]),
    );
  }

  req.body = { is_active: req.body.is_active };
  return next();
};

module.exports = {
  validateGetBranchesQuery,
  validateCreateBranch,
  validateUpdateBranch,
  validateUpdateBranchStatus,
};
