const authService = require("./auth.service");

/**
 * Handles POST /api/auth/login.
 */
const login = async (req, res) => {
  const { email, password } = req.body;
  const result = await authService.login(email, password, req.ip);

  return res.status(200).json({
    success: true,
    message: "Login successful",
    data: result,
  });
};

module.exports = {
  login,
};
