const shiftService = require("./shift.service");

const getCurrentShift = async (req, res) => {
  const shift = await shiftService.getCurrentShift(req.user);
  return res.status(200).json({
    success: true,
    message: shift ? "Active shift retrieved." : "No open shift found.",
    data: shift,
  });
};

const openShift = async (req, res) => {
  const shift = await shiftService.openShift(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Cashier shift opened successfully.",
    data: shift,
  });
};

const closeShift = async (req, res) => {
  const summary = await shiftService.closeShift(req.body, req.user);
  return res.status(200).json({
    success: true,
    message: "Cashier shift closed successfully.",
    data: summary,
  });
};

const listShifts = async (req, res) => {
  const items = await shiftService.listShifts(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Shifts retrieved successfully.",
    count: items.length,
    data: items,
  });
};

module.exports = {
  getCurrentShift,
  openShift,
  closeShift,
  listShifts,
};
