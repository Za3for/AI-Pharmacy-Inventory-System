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

module.exports = {
  validateCreateUser,
  validateGetUsersQuery,
  ALLOWED_ACCOUNT_STATUSES,
};
