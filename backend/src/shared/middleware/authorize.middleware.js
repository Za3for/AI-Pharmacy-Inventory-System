const AppError = require("../errors/app-error");
const userRepository = require("../../features/users/user.repository");

/**
 * Restricts route access to users holding one of the allowed role names.
 * @param {...string} allowedRoles
 */
const authorizeRoles = (...allowedRoles) => {
  return async (req, res, next) => {
    if (!req.user || !req.user.roleId) {
      return next(new AppError("Authentication required.", 401));
    }

    let roleName = req.user.roleName;
    if (!roleName) {
      const role = await userRepository.findRoleById(req.user.roleId);
      roleName = role ? role.role_name : null;
    }

    if (!roleName) {
      return next(new AppError("User role not found.", 403));
    }

    if (!allowedRoles.includes(roleName)) {
      return next(
        new AppError("Access denied. You do not have permission.", 403),
      );
    }

    return next();
  };
};

module.exports = authorizeRoles;
