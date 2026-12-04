const branchService = require("./branch.service");

const getBranches = async (req, res) => {
  const branches = await branchService.getBranches(req.validatedIsActive ?? null);
  return res.status(200).json({
    success: true,
    message: "Branches retrieved successfully.",
    count: branches.length,
    data: branches,
  });
};

const getBranchById = async (req, res) => {
  const branch = await branchService.getBranchById(req.params.id);
  return res.status(200).json({
    success: true,
    message: "Branch retrieved successfully.",
    data: branch,
  });
};

const createBranch = async (req, res) => {
  const branch = await branchService.createBranch(req.body, req.user.userId);
  return res.status(201).json({
    success: true,
    message: "Branch created successfully.",
    data: branch,
  });
};

const updateBranch = async (req, res) => {
  const branch = await branchService.updateBranch(
    req.params.id,
    req.body,
    req.user.userId,
  );
  return res.status(200).json({
    success: true,
    message: "Branch updated successfully.",
    data: branch,
  });
};

const updateBranchStatus = async (req, res) => {
  const branch = await branchService.updateBranchStatus(
    req.params.id,
    req.body.is_active,
    req.user.userId,
  );
  return res.status(200).json({
    success: true,
    message: `Branch ${req.body.is_active ? "activated" : "deactivated"} successfully.`,
    data: branch,
  });
};

const checkBranchAvailability = async (req, res) => {
  const availability = await branchService.checkBranchAvailability(req.params.id);
  return res.status(200).json({
    success: true,
    message: availability.available
      ? "Branch is available."
      : "Branch is currently unavailable.",
    data: availability,
  });
};

const deleteBranch = async (req, res) => {
  const result = await branchService.deleteBranch(
    req.params.id,
    req.user.userId,
    req.user.branchId,
  );
  return res.status(200).json({
    success: true,
    message: "Branch and all associated users & data deleted successfully.",
    data: result,
  });
};

module.exports = {
  getBranches,
  getBranchById,
  createBranch,
  updateBranch,
  updateBranchStatus,
  deleteBranch,
  checkBranchAvailability,
};
