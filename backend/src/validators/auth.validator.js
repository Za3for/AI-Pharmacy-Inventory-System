const validateLogin = (req, res, next) => {
  const { email, password } = req.body || {};

  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !email.trim() ||
    !password
  ) {
    return res.status(400).json({
      success: false,
      message: "Valid email and password are required",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!emailRegex.test(normalizedEmail)) {
    return res.status(400).json({
      success: false,
      message: "Invalid email format",
    });
  }

  if (password.length > 72) {
    return res.status(400).json({
      success: false,
      message: "Password exceeds maximum allowed length",
    });
  }

  req.body.email = normalizedEmail;

  next();
};

module.exports = {
  validateLogin,
};
