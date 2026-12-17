const express = require("express");
const authController = require("./auth.controller");
const {
  validateLogin,
  validateChangePassword,
  validateForgotPassword,
  validateResetPassword,
  validateSetupAdmin,
} = require("./auth.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const {
  loginLimiter,
  passwordLimiter,
  setupLimiter,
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

router.post(
  "/logout",
  authenticateToken,
  authController.logout,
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

router.get("/setup-status", authController.getSetupStatus);

router.post(
  "/setup-admin",
  setupLimiter,
  validateSetupAdmin,
  authController.setupAdmin,
);

module.exports = router;
