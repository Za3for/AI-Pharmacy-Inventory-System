const validateCreateUser = (userData) => {
  const errors = [];

  const { branch_id, role_id, full_name, email, password } = userData;

  if (
    !branch_id ||
    !Number.isInteger(Number(branch_id)) ||
    Number(branch_id) <= 0
  ) {
    errors.push("A valid branch_id is required.");
  }

  if (!role_id || !Number.isInteger(Number(role_id)) || Number(role_id) <= 1) {
    errors.push("A valid role_id is required. Admin role cannot be assigned.");
  }

  if (!full_name || typeof full_name !== "string" || !full_name.trim()) {
    errors.push("Full name is required.");
  }

  if (!email || typeof email !== "string") {
    errors.push("Email is required.");
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    errors.push("A valid email address is required.");
  }

  if (!password || typeof password !== "string" || password.length < 8) {
    errors.push("Password must be at least 8 characters long.");
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
};

module.exports = { validateCreateUser };
