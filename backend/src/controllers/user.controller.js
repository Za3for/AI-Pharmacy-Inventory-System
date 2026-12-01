const userService = require("../services/user.service");

const createUser = async (req, res) => {
  try {
    const userData = req.body || {};

    const result = await userService.createUser(userData);

    return res.status(201).json({
      success: true,
      message: "User created successfully. Awaiting admin approval.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        ...(error.details && { errors: error.details }),
      });
    }

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "Email already exists.",
      });
    }

    console.error("Create user error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
};

const getUsers = async (req, res) => {
  try {
    const accountStatus = req.query.status || null;

    const users = await userService.getUsers(accountStatus);

    return res.status(200).json({
      success: true,
      message: "Users retrieved successfully.",
      count: users.length,
      data: users,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Get users error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
};

module.exports = {
  createUser,
  getUsers,
};
