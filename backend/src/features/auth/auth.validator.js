const AppError = require("../../shared/errors/app-error");
const {
  isPlainObject,
  parsePositiveInt,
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

/**
 * Validates POST /api/auth/setup-admin one-time initial admin creation payload.
 */
const validateSetupAdmin = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["Request body must be a JSON object."]),
    );
  }

  const errors = [];
  const { setup_secret, full_name, email, password, branch_id } = req.body;

  if (typeof setup_secret !== "string" || !setup_secret.trim()) {
    errors.push("setup_secret is required.");
  }

  let trimmedName = "";
  if (typeof full_name !== "string" || full_name.trim().length < 2) {
    errors.push("full_name must be at least 2 characters long.");
  } else if (full_name.trim().length > 150) {
    errors.push("full_name must not exceed 150 characters.");
  } else {
    trimmedName = full_name.trim();
  }

  let normalizedEmail = "";
  if (typeof email !== "string" || !email.trim()) {
    errors.push("email is required.");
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

  let parsedBranchId;
  if (branch_id !== undefined && branch_id !== null) {
    parsedBranchId = parsePositiveInt(branch_id);
    if (!parsedBranchId) {
      errors.push("A valid branch_id is required.");
    }
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = {
    setup_secret: setup_secret.trim(),
    full_name: trimmedName,
    email: normalizedEmail,
    password,
    ...(parsedBranchId !== undefined && { branch_id: parsedBranchId }),
  };
  return next();
};

module.exports = {
  validateLogin,
  validateChangePassword,
  validateForgotPassword,
  validateResetPassword,
  validateSetupAdmin,
};
