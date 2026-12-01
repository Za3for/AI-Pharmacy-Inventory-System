const userRepository = require("../repositories/user.repository");

const authorizeRoles = (...allowedRoles) => {
  return async (req, res, next) => {
    try {
      // Make sure authentication ran first
      if (!req.user || !req.user.roleId) {
        return res.status(401).json({
          success: false,
          message: "Authentication required.",
        });
      }

      // Get the user's role from the database
      const role = await userRepository.findRoleById(req.user.roleId);

      if (!role) {
        return res.status(403).json({
          success: false,
          message: "User role not found.",
        });
      }

      // Check whether the user's role is allowed
      if (!allowedRoles.includes(role.role_name)) {
        return res.status(403).json({
          success: false,
          message: "Access denied. You do not have permission.",
        });
      }

      next();
    } catch (error) {
      console.error("Authorization error:", error);

      return res.status(500).json({
        success: false,
        message: "Internal server error.",
      });
    }
  };
};

module.exports = authorizeRoles;
