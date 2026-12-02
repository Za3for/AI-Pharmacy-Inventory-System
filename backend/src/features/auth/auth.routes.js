const express = require("express");
const authController = require("./auth.controller");
const { validateLogin } = require("./auth.validator");
const { loginLimiter } = require("../../shared/middleware/rate-limit.middleware");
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

module.exports = router;
