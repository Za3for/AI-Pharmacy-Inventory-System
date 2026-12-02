const userService = require("./user.service");

/**
 * Handles POST /api/users.
 */
const createUser = async (req, res) => {
  const result = await userService.createUser(req.body);

  return res.status(201).json({
    success: true,
    message: "User created successfully. Awaiting admin approval.",
    data: result,
  });
};

/**
 * Handles GET /api/users.
 */
const getUsers = async (req, res) => {
  const users = await userService.getUsers(req.validatedStatus ?? null);

  return res.status(200).json({
    success: true,
    message: "Users retrieved successfully.",
    count: users.length,
    data: users,
  });
};

module.exports = {
  createUser,
  getUsers,
};
