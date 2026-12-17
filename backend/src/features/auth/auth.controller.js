const authService = require("./auth.service");

const login = async (req, res) => {
  const { email, password } = req.body;
  const result = await authService.login(email, password, req.ip);

  return res.status(200).json({
    success: true,
    message: "Login successful",
    data: result,
  });
};

const changePassword = async (req, res) => {
  const { current_password, new_password } = req.body;
  await authService.changePassword(
    req.user.userId,
    current_password,
    new_password,
  );

  return res.status(200).json({
    success: true,
    message: "Password changed successfully.",
  });
};

const forgotPassword = async (req, res) => {
  const result = await authService.forgotPassword(req.body.email);

  return res.status(200).json({
    success: true,
    message: result.message,
    ...(result.reset_token && { data: { reset_token: result.reset_token } }),
  });
};

const resetPassword = async (req, res) => {
  const { token, new_password } = req.body;
  await authService.resetPassword(token, new_password);

  return res.status(200).json({
    success: true,
    message: "Password has been reset successfully.",
  });
};

const getSetupStatus = async (req, res) => {
  const status = await authService.getSetupStatus();
  return res.status(200).json({
    success: true,
    message: "System setup status retrieved successfully.",
    data: status,
  });
};

const setupAdmin = async (req, res) => {
  const result = await authService.setupInitialAdmin(req.body);
  return res.status(201).json({
    success: true,
    message: "Initial system admin created successfully.",
    data: result,
  });
};

const logout = async (req, res) => {
  await authService.logout(req.user.userId);
  return res.status(200).json({
    success: true,
    message: "Logged out successfully. Existing tokens have been revoked.",
  });
};

module.exports = {
  login,
  logout,
  changePassword,
  forgotPassword,
  resetPassword,
  getSetupStatus,
  setupAdmin,
};
