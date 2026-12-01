const express = require("express");

const userController = require("../controllers/user.controller");
const authenticateToken = require("../middleware/auth.middleware");
const authorizeRoles = require("../middleware/authorize.middleware");

const router = express.Router();

// Get all users - Admin only
router.get(
  "/",
  authenticateToken,
  authorizeRoles("admin"),
  userController.getUsers,
);

// Create a new user - Admin only
router.post(
  "/",
  authenticateToken,
  authorizeRoles("admin"),
  userController.createUser,
);

module.exports = router;
