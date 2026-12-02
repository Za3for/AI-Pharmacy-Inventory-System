const express = require("express");
const profileController = require("./profile.controller");
const { validateUpdateProfile } = require("./profile.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");

const router = express.Router();

router.use(authenticateToken);

router.get("/", profileController.getProfile);
router.patch("/", validateUpdateProfile, profileController.updateProfile);

module.exports = router;
