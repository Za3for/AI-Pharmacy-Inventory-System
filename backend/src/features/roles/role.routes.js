const express = require("express");
const roleController = require("./role.controller");
const { validateCreateRole, validateUpdateRole } = require("./role.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const validateIdParam = require("../../shared/middleware/validate-id.middleware");

const router = express.Router();

router.use(authenticateToken, authorizeRoles("admin"));

router.get("/", roleController.getRoles);
router.get("/:id", validateIdParam("id"), roleController.getRoleById);
router.post("/", validateCreateRole, roleController.createRole);
router.patch(
  "/:id",
  validateIdParam("id"),
  validateUpdateRole,
  roleController.updateRole,
);

module.exports = router;
