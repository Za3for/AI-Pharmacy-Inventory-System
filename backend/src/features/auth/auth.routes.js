const express = require("express");
const authController = require("./auth.controller");
const {
  validateLogin,
  validateChangePassword,
  validateForgotPassword,
  validateResetPassword,
} = require("./auth.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const {
  loginLimiter,
  passwordLimiter,
} = require("../../shared/middleware/rate-limit.middleware");
const {
  bruteForceGuard,
} = require("../../shared/middleware/brute-force.middleware");

const router = express.Router();

router.post(
  "/login",
  loginLimiter,
  validateLogin,
  bruteForceGuard,
  authController.login,
);

router.patch(
  "/change-password",
  authenticateToken,
  passwordLimiter,
  validateChangePassword,
  authController.changePassword,
);

router.post(
  "/forgot-password",
  passwordLimiter,
  validateForgotPassword,
  authController.forgotPassword,
);

router.post(
  "/reset-password",
  passwordLimiter,
  validateResetPassword,
  authController.resetPassword,
);

module.exports = router;
