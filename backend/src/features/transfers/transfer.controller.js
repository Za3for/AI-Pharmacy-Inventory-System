const transferService = require("./transfer.service");

const getTransfers = async (req, res) => {
  const transfers = await transferService.getTransfers(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Transfers retrieved successfully.",
    count: transfers.length,
    data: transfers,
  });
};

const getTransferById = async (req, res) => {
  const transfer = await transferService.getTransferById(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Transfer retrieved successfully.",
    data: transfer,
  });
};

const createTransfer = async (req, res) => {
  const transfer = await transferService.createTransfer(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Transfer request created and stock reserved.",
    data: transfer,
  });
};

const approveTransfer = async (req, res) => {
  const transfer = await transferService.approveTransfer(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Transfer approved successfully.",
    data: transfer,
  });
};

const rejectTransfer = async (req, res) => {
  const transfer = await transferService.rejectTransfer(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Transfer rejected and reserved stock released.",
    data: transfer,
  });
};

const cancelTransfer = async (req, res) => {
  const transfer = await transferService.cancelTransfer(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Transfer cancelled and reserved stock released.",
    data: transfer,
  });
};

const dispatchTransfer = async (req, res) => {
  const transfer = await transferService.dispatchTransfer(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Transfer dispatched (in_transit).",
    data: transfer,
  });
};

const completeTransfer = async (req, res) => {
  const transfer = await transferService.completeTransfer(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Transfer completed and destination inventory updated.",
    data: transfer,
  });
};

module.exports = {
  getTransfers,
  getTransferById,
  createTransfer,
  approveTransfer,
  rejectTransfer,
  cancelTransfer,
  dispatchTransfer,
  completeTransfer,
};
