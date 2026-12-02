const express = require("express");
const userController = require("./user.controller");
const {
  validateCreateUser,
  validateGetUsersQuery,
  validateUpdateAccountStatus,
  validateUpdateUserRole,
  validateUpdateUserBranch,
  validateAdminResetPassword,
} = require("./user.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const validateIdParam = require("../../shared/middleware/validate-id.middleware");
const {
  registerLimiter,
} = require("../../shared/middleware/rate-limit.middleware");

const router = express.Router();

router.use(authenticateToken, authorizeRoles("admin"));

router.get("/", validateGetUsersQuery, userController.getUsers);
router.get("/:id", validateIdParam("id"), userController.getUserById);
router.post("/", registerLimiter, validateCreateUser, userController.createUser);

router.patch(
  "/:id/approve",
  validateIdParam("id"),
  userController.approveUser,
);
router.patch("/:id/reject", validateIdParam("id"), userController.rejectUser);
router.patch(
  "/:id/status",
  validateIdParam("id"),
  validateUpdateAccountStatus,
  userController.updateAccountStatus,
);
router.patch(
  "/:id/role",
  validateIdParam("id"),
  validateUpdateUserRole,
  userController.updateUserRole,
);
router.patch(
  "/:id/branch",
  validateIdParam("id"),
  validateUpdateUserBranch,
  userController.updateUserBranch,
);
router.patch(
  "/:id/reset-password",
  validateIdParam("id"),
  validateAdminResetPassword,
  userController.adminResetPassword,
);

module.exports = router;
