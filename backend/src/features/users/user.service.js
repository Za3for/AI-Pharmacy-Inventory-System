const bcrypt = require("bcryptjs");
const AppError = require("../../shared/errors/app-error");
const userRepository = require("./user.repository");

const BCRYPT_SALT_ROUNDS = 12;

/**
 * Creates a new user account in 'pending' status after verifying branch, role, and unique email.
 * @param {{ branch_id: number, role_id: number, full_name: string, email: string, password: string }} userData
 */
const createUser = async (userData) => {
  const { branch_id, role_id, full_name, email, password } = userData;

  const branch = await userRepository.findBranchById(branch_id);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive", 400);
  }

  const role = await userRepository.findRoleById(role_id);
  if (!role) {
    throw new AppError("Role not found", 400);
  }

  if (role.role_name.toLowerCase() === "admin") {
    throw new AppError("Admin role cannot be assigned", 400);
  }

  const existingUser = await userRepository.findByEmail(email);
  if (existingUser) {
    throw new AppError("Email already exists", 409);
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

  const userId = await userRepository.createUser({
    branch_id,
    role_id,
    full_name,
    email,
    password_hash: passwordHash,
  });

  return {
    user_id: userId,
    full_name,
    email,
    branch_id,
    role_id,
    role_name: role.role_name,
    account_status: "pending",
  };
};

/**
 * Retrieves users optionally filtered by account status.
 * @param {string|null} [accountStatus=null]
 */
const getUsers = async (accountStatus = null) => {
  return userRepository.getAllUsers(accountStatus);
};

module.exports = {
  createUser,
  getUsers,
};
