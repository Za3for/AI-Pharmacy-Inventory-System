const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const userRepository = require("../repositories/user.repository");

const login = async (email, password) => {
  const user = await userRepository.findByEmail(email);

  if (!user) {
    throw new Error("Invalid email or password");
  }

  if (user.account_status === "pending") {
    throw new Error("Account is pending approval");
  }

  if (user.account_status === "inactive") {
    throw new Error("Account is inactive");
  }

  if (user.account_status !== "active") {
    throw new Error("Invalid account status");
  }

  const isPasswordValid = await bcrypt.compare(password, user.password_hash);

  if (!isPasswordValid) {
    throw new Error("Invalid email or password");
  }

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }

  const token = jwt.sign(
    {
      userId: user.user_id,
      roleId: user.role_id,
      branchId: user.branch_id,
    },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || "1h",
    },
  );

  return {
    token,
    user: {
      user_id: user.user_id,
      full_name: user.full_name,
      email: user.email,
      role_id: user.role_id,
      branch_id: user.branch_id,
      account_status: user.account_status,
    },
  };
};

module.exports = {
  login,
};
