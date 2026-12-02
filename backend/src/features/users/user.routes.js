const express = require("express");
const userController = require("./user.controller");
const {
  validateCreateUser,
  validateGetUsersQuery,
} = require("./user.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const {
  registerLimiter,
} = require("../../shared/middleware/rate-limit.middleware");

const router = express.Router();

router.use(authenticateToken, authorizeRoles("admin"));

// Get all users - Admin only
router.get("/", validateGetUsersQuery, userController.getUsers);

// Create a new user - Admin only
router.post("/", registerLimiter, validateCreateUser, userController.createUser);

module.exports = router;
