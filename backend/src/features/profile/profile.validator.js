const AppError = require("../../shared/errors/app-error");
const {
  isPlainObject,
  normalizeEmail,
  isValidEmail,
} = require("../../shared/utils/validators");

const RESTRICTED_FIELDS = new Set([
  "user_id",
  "role_id",
  "branch_id",
  "account_status",
  "password",
  "password_hash",
]);

const validateUpdateProfile = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["Request body must be a JSON object."]),
    );
  }

  for (const field of Object.keys(req.body)) {
    if (RESTRICTED_FIELDS.has(field)) {
      return next(
        new AppError(`Field '${field}' cannot be modified via profile.`, 400),
      );
    }
  }

  const errors = [];
  const sanitized = {};

  if (Object.prototype.hasOwnProperty.call(req.body, "full_name")) {
    if (typeof req.body.full_name !== "string" || !req.body.full_name.trim()) {
      errors.push("Full name must be a non-empty string.");
    } else if (req.body.full_name.trim().length > 150) {
      errors.push("Full name must not exceed 150 characters.");
    } else {
      sanitized.full_name = req.body.full_name.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "email")) {
    if (typeof req.body.email !== "string" || !req.body.email.trim()) {
      errors.push("Email must be a non-empty string.");
    } else {
      const normalized = normalizeEmail(req.body.email);
      if (!isValidEmail(normalized)) {
        errors.push("A valid email address is required.");
      } else {
        sanitized.email = normalized;
      }
    }
  }

  if (Object.keys(sanitized).length === 0 && errors.length === 0) {
    errors.push("At least one of full_name or email is required.");
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

module.exports = {
  validateUpdateProfile,
};
