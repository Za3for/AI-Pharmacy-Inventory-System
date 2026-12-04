const express = require("express");
const branchController = require("./branch.controller");
const {
  validateGetBranchesQuery,
  validateCreateBranch,
  validateUpdateBranch,
  validateUpdateBranchStatus,
} = require("./branch.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const validateIdParam = require("../../shared/middleware/validate-id.middleware");

const router = express.Router();

router.use(authenticateToken);

router.get(
  "/",
  authorizeRoles("admin", "manager"),
  validateGetBranchesQuery,
  branchController.getBranches,
);

router.get(
  "/:id/availability",
  validateIdParam("id"),
  branchController.checkBranchAvailability,
);

router.get(
  "/:id",
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  branchController.getBranchById,
);

router.post(
  "/",
  authorizeRoles("admin"),
  validateCreateBranch,
  branchController.createBranch,
);

router.patch(
  "/:id",
  authorizeRoles("admin"),
  validateIdParam("id"),
  validateUpdateBranch,
  branchController.updateBranch,
);

router.patch(
  "/:id/status",
  authorizeRoles("admin"),
  validateIdParam("id"),
  validateUpdateBranchStatus,
  branchController.updateBranchStatus,
);

router.delete(
  "/:id",
  authorizeRoles("admin"),
  validateIdParam("id"),
  branchController.deleteBranch,
);

module.exports = router;
