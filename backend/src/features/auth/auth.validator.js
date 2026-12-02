const AppError = require("../../shared/errors/app-error");
const {
  isPlainObject,
  normalizeEmail,
  isValidEmail,
  isWithinBcryptLimit,
  isStrongPassword,
} = require("../../shared/utils/validators");

/**
 * Validates and normalizes the login request body.
 */
const validateLogin = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Valid email and password are required", 400));
  }

  const { email, password } = req.body;

  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !email.trim() ||
    !password
  ) {
    return next(new AppError("Valid email and password are required", 400));
  }

  const normalizedEmail = normalizeEmail(email);

  if (!isValidEmail(normalizedEmail)) {
    return next(new AppError("Invalid email format", 400));
  }

  if (!isWithinBcryptLimit(password)) {
    return next(new AppError("Password exceeds maximum allowed length", 400));
  }

  req.body.email = normalizedEmail;

  return next();
};

/**
 * Validates PATCH /api/auth/change-password payload.
 */
const validateChangePassword = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["Request body must be a JSON object."]),
    );
  }

  const { current_password, new_password } = req.body;
  const errors = [];

  if (typeof current_password !== "string" || !current_password) {
    errors.push("current_password is required.");
  } else if (!isWithinBcryptLimit(current_password)) {
    errors.push("current_password exceeds maximum allowed length.");
  }

  if (typeof new_password !== "string" || !isWithinBcryptLimit(new_password)) {
    errors.push("new_password exceeds maximum allowed length.");
  } else if (!isStrongPassword(new_password)) {
    errors.push(
      "new_password must be at least 8 characters and include uppercase, lowercase, number, and special character.",
    );
  } else if (current_password === new_password) {
    errors.push("New password must be different from current password.");
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = { current_password, new_password };
  return next();
};

/**
 * Validates POST /api/auth/forgot-password payload.
 */
const validateForgotPassword = (req, res, next) => {
  if (!isPlainObject(req.body) || typeof req.body.email !== "string" || !req.body.email.trim()) {
    return next(new AppError("Valid email is required", 400));
  }

  const normalizedEmail = normalizeEmail(req.body.email);
  if (!isValidEmail(normalizedEmail)) {
    return next(new AppError("Invalid email format", 400));
  }

  req.body = { email: normalizedEmail };
  return next();
};

/**
 * Validates POST /api/auth/reset-password payload.
 */
const validateResetPassword = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["Request body must be a JSON object."]),
    );
  }

  const { token, new_password } = req.body;
  const errors = [];

  if (typeof token !== "string" || !token.trim()) {
    errors.push("Reset token is required.");
  }

  if (typeof new_password !== "string" || !isWithinBcryptLimit(new_password)) {
    errors.push("new_password exceeds maximum allowed length.");
  } else if (!isStrongPassword(new_password)) {
    errors.push(
      "new_password must be at least 8 characters and include uppercase, lowercase, number, and special character.",
    );
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = { token: token.trim(), new_password };
  return next();
};

module.exports = {
  validateLogin,
  validateChangePassword,
  validateForgotPassword,
  validateResetPassword,
};
