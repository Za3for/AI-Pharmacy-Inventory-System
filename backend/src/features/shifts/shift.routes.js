const express = require("express");
const shiftController = require("./shift.controller");
const {
  validateOpenShift,
  validateCloseShift,
  validateListShiftsQuery,
} = require("./shift.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");

const router = express.Router();

router.use(authenticateToken);

router.get(
  "/",
  authorizeRoles("admin", "manager"),
  validateListShiftsQuery,
  shiftController.listShifts,
);

router.get(
  "/current",
  authorizeRoles("admin", "manager", "pharmacist"),
  shiftController.getCurrentShift,
);

router.post(
  "/open",
  authorizeRoles("admin", "manager", "pharmacist"),
  validateOpenShift,
  shiftController.openShift,
);

router.post(
  "/close",
  authorizeRoles("admin", "manager", "pharmacist"),
  validateCloseShift,
  shiftController.closeShift,
);

module.exports = router;
