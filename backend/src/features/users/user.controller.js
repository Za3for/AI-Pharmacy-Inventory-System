const userService = require("./user.service");

const createUser = async (req, res) => {
  const result = await userService.createUser(req.body, req.user.userId);

  return res.status(201).json({
    success: true,
    message: "User created successfully. Awaiting admin approval.",
    data: result,
  });
};

const getUsers = async (req, res) => {
  const users = await userService.getUsers(req.validatedStatus ?? null);

  return res.status(200).json({
    success: true,
    message: "Users retrieved successfully.",
    count: users.length,
    data: users,
  });
};

const getUserById = async (req, res) => {
  const user = await userService.getUserById(req.params.id);

  return res.status(200).json({
    success: true,
    message: "User retrieved successfully.",
    data: user,
  });
};

const approveUser = async (req, res) => {
  const user = await userService.approveUser(req.params.id, req.user.userId);

  return res.status(200).json({
    success: true,
    message: "User approved and activated successfully.",
    data: user,
  });
};

const rejectUser = async (req, res) => {
  const user = await userService.rejectUser(req.params.id, req.user.userId);

  return res.status(200).json({
    success: true,
    message: "User rejected successfully.",
    data: user,
  });
};

const updateAccountStatus = async (req, res) => {
  const user = await userService.updateAccountStatus(
    req.params.id,
    req.body.account_status,
    req.user.userId,
  );

  return res.status(200).json({
    success: true,
    message: `User account status updated to ${req.body.account_status}.`,
    data: user,
  });
};

const updateUserRole = async (req, res) => {
  const user = await userService.updateUserRole(
    req.params.id,
    req.body.role_id,
    req.user.userId,
  );

  return res.status(200).json({
    success: true,
    message: "User role updated successfully.",
    data: user,
  });
};

const updateUserBranch = async (req, res) => {
  const user = await userService.updateUserBranch(
    req.params.id,
    req.body.branch_id,
    req.user.userId,
  );

  return res.status(200).json({
    success: true,
    message: "User branch updated successfully.",
    data: user,
  });
};

const adminResetPassword = async (req, res) => {
  const result = await userService.adminResetPassword(
    req.params.id,
    req.body.new_password,
    req.user.userId,
  );

  return res.status(200).json({
    success: true,
    message: "User password reset successfully.",
    data: result,
  });
};

module.exports = {
  createUser,
  getUsers,
  getUserById,
  approveUser,
  rejectUser,
  updateAccountStatus,
  updateUserRole,
  updateUserBranch,
  adminResetPassword,
};
