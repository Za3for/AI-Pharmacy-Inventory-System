const AppError = require("../../shared/errors/app-error");
const {
  isPlainObject,
  parsePositiveInt,
  normalizeEmail,
  isValidEmail,
  isWithinBcryptLimit,
  isStrongPassword,
} = require("../../shared/utils/validators");

const ALLOWED_ACCOUNT_STATUSES = ["pending", "active", "inactive"];
const MANAGEABLE_STATUSES = ["active", "inactive"];

/**
 * Validates and sanitizes POST /api/users request body.
 */
const validateCreateUser = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, [
        "Request body must be a JSON object.",
      ]),
    );
  }

  const errors = [];
  const { branch_id, role_id, full_name, email, password } = req.body;

  const parsedBranchId = parsePositiveInt(branch_id);
  if (!parsedBranchId) {
    errors.push("A valid branch_id is required.");
  }

  const parsedRoleId = parsePositiveInt(role_id);
  if (!parsedRoleId) {
    errors.push("A valid role_id is required.");
  }

  let trimmedName = "";
  if (typeof full_name !== "string" || !full_name.trim()) {
    errors.push("Full name is required.");
  } else {
    trimmedName = full_name.trim();
    if (trimmedName.length > 150) {
      errors.push("Full name must not exceed 150 characters.");
    }
  }

  let normalizedEmail = "";
  if (typeof email !== "string" || !email.trim()) {
    errors.push("Email is required.");
  } else {
    normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      errors.push("A valid email address is required.");
    }
  }

  if (typeof password !== "string" || !isWithinBcryptLimit(password)) {
    errors.push("Password exceeds maximum allowed length.");
  } else if (!isStrongPassword(password)) {
    errors.push(
      "Password must be at least 8 characters and include uppercase, lowercase, number, and special character.",
    );
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = {
    branch_id: parsedBranchId,
    role_id: parsedRoleId,
    full_name: trimmedName,
    email: normalizedEmail,
    password,
  };

  return next();
};

/**
 * Validates optional ?status= query parameter on GET /api/users.
 */
const validateGetUsersQuery = (req, res, next) => {
  const { status } = req.query;

  if (status === undefined || status === "") {
    req.validatedStatus = null;
    return next();
  }

  if (typeof status !== "string") {
    return next(new AppError("Invalid account status.", 400));
  }

  const normalizedStatus = status.trim().toLowerCase();
  if (!ALLOWED_ACCOUNT_STATUSES.includes(normalizedStatus)) {
    return next(new AppError("Invalid account status.", 400));
  }

  req.validatedStatus = normalizedStatus;
  return next();
};

/**
 * Validates PATCH /api/users/:id/status body.
 */
const validateUpdateAccountStatus = (req, res, next) => {
  if (!isPlainObject(req.body) || typeof req.body.account_status !== "string") {
    return next(
      new AppError("Validation failed", 400, [
        "account_status must be 'active' or 'inactive'.",
      ]),
    );
  }

  const normalized = req.body.account_status.trim().toLowerCase();
  if (!MANAGEABLE_STATUSES.includes(normalized)) {
    return next(
      new AppError("Validation failed", 400, [
        "account_status must be 'active' or 'inactive'.",
      ]),
    );
  }

  req.body = { account_status: normalized };
  return next();
};

/**
 * Validates PATCH /api/users/:id/role body.
 */
const validateUpdateUserRole = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["A valid role_id is required."]),
    );
  }

  const parsedRoleId = parsePositiveInt(req.body.role_id);
  if (!parsedRoleId) {
    return next(
      new AppError("Validation failed", 400, ["A valid role_id is required."]),
    );
  }

  req.body = { role_id: parsedRoleId };
  return next();
};

/**
 * Validates PATCH /api/users/:id/branch body.
 */
const validateUpdateUserBranch = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["A valid branch_id is required."]),
    );
  }

  const parsedBranchId = parsePositiveInt(req.body.branch_id);
  if (!parsedBranchId) {
    return next(
      new AppError("Validation failed", 400, ["A valid branch_id is required."]),
    );
  }

  req.body = { branch_id: parsedBranchId };
  return next();
};

/**
 * Validates PATCH /api/users/:id/reset-password body.
 */
const validateAdminResetPassword = (req, res, next) => {
  if (!isPlainObject(req.body) || typeof req.body.new_password !== "string") {
    return next(
      new AppError("Validation failed", 400, ["new_password is required."]),
    );
  }

  const { new_password } = req.body;
  if (!isWithinBcryptLimit(new_password)) {
    return next(
      new AppError("Validation failed", 400, [
        "Password exceeds maximum allowed length.",
      ]),
    );
  }

  if (!isStrongPassword(new_password)) {
    return next(
      new AppError("Validation failed", 400, [
        "Password must be at least 8 characters and include uppercase, lowercase, number, and special character.",
      ]),
    );
  }

  req.body = { new_password };
  return next();
};

module.exports = {
  validateCreateUser,
  validateGetUsersQuery,
  validateUpdateAccountStatus,
  validateUpdateUserRole,
  validateUpdateUserBranch,
  validateAdminResetPassword,
  ALLOWED_ACCOUNT_STATUSES,
};
