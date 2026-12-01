const bcrypt = require("bcryptjs");

const userRepository = require("../repositories/user.repository");
const { validateCreateUser } = require("../validators/user.validator");

// Create a new user
const createUser = async (userData) => {
  // 1. Validate input
  const validation = validateCreateUser(userData);

  if (!validation.isValid) {
    const error = new Error("Validation failed");
    error.statusCode = 400;
    error.details = validation.errors;
    throw error;
  }

  const { branch_id, role_id, full_name, email, password } = userData;

  // 2. Check branch
  const branch = await userRepository.findBranchById(branch_id);

  if (!branch || !branch.is_active) {
    const error = new Error("Branch not found or inactive");
    error.statusCode = 400;
    throw error;
  }

  // 3. Check role
  const role = await userRepository.findRoleById(role_id);

  if (!role) {
    const error = new Error("Role not found");
    error.statusCode = 400;
    throw error;
  }

  // 4. Check duplicate email
  const existingUser = await userRepository.findByEmail(email.trim());

  if (existingUser) {
    const error = new Error("Email already exists");
    error.statusCode = 409;
    throw error;
  }

  // 5. Hash password
  const passwordHash = await bcrypt.hash(password, 12);

  // 6. Create user
  const userId = await userRepository.createUser({
    branch_id,
    role_id,
    full_name: full_name.trim(),
    email: email.trim().toLowerCase(),
    password_hash: passwordHash,
  });

  return {
    user_id: userId,
    full_name: full_name.trim(),
    email: email.trim().toLowerCase(),
    branch_id,
    role_id,
    account_status: "pending",
  };
};

// Get users
const getUsers = async (accountStatus) => {
  const allowedStatuses = ["pending", "active", "inactive"];

  if (accountStatus && !allowedStatuses.includes(accountStatus)) {
    const error = new Error("Invalid account status.");
    error.statusCode = 400;
    throw error;
  }

  return await userRepository.getAllUsers(accountStatus || null);
};

module.exports = {
  createUser,
  getUsers,
};
