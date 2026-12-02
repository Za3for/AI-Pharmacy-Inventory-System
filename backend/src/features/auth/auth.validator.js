const AppError = require("../../shared/errors/app-error");
const {
  isPlainObject,
  normalizeEmail,
  isValidEmail,
  isWithinBcryptLimit,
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

module.exports = {
  validateLogin,
};
