const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const branchRepository = require("./branch.repository");

const formatBranch = (branch) => ({
  ...branch,
  is_active: Boolean(branch.is_active),
  user_count: Number(branch.user_count || 0),
});

const getBranches = async (isActiveFilter = null) => {
  const branches = await branchRepository.findAll(isActiveFilter);
  return branches.map(formatBranch);
};

const getBranchById = async (branchId) => {
  const branch = await branchRepository.findById(branchId);
  if (!branch) {
    throw new AppError("Branch not found", 404);
  }
  return formatBranch(branch);
};

const createBranch = async (branchData, actorUserId) => {
  const existing = await branchRepository.findByCode(branchData.branch_code);
  if (existing) {
    throw new AppError("Branch code already exists", 409);
  }

  const branchId = await branchRepository.createBranch(branchData);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "BRANCH_CREATED",
    entityType: "branch",
    entityId: branchId,
    details: {
      branch_name: branchData.branch_name,
      branch_code: branchData.branch_code,
    },
  });

  return getBranchById(branchId);
};

const updateBranch = async (branchId, updates, actorUserId) => {
  const existing = await branchRepository.findById(branchId);
  if (!existing) {
    throw new AppError("Branch not found", 404);
  }

  if (updates.branch_code && updates.branch_code !== existing.branch_code) {
    const duplicate = await branchRepository.findByCode(updates.branch_code);
    if (duplicate) {
      throw new AppError("Branch code already exists", 409);
    }
  }

  await branchRepository.updateBranch(branchId, updates);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "BRANCH_UPDATED",
    entityType: "branch",
    entityId: branchId,
    details: updates,
  });

  return getBranchById(branchId);
};

const updateBranchStatus = async (branchId, isActive, actorUserId) => {
  const existing = await branchRepository.findById(branchId);
  if (!existing) {
    throw new AppError("Branch not found", 404);
  }

  await branchRepository.updateBranchStatus(branchId, isActive);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "BRANCH_STATUS_UPDATED",
    entityType: "branch",
    entityId: branchId,
    details: {
      previous_is_active: Boolean(existing.is_active),
      new_is_active: isActive,
    },
  });

  return getBranchById(branchId);
};

/**
 * Checks whether both the database and the requested branch are operational.
 * Returns 503 if the database itself is unreachable.
 */
const checkBranchAvailability = async (branchId) => {
  try {
    await branchRepository.pingDatabase();
  } catch (error) {
    throw new AppError("Database service is temporarily unavailable.", 503);
  }

  const branch = await branchRepository.findById(branchId);
  if (!branch) {
    throw new AppError("Branch not found", 404);
  }

  const isActive = Boolean(branch.is_active);
  return {
    branch_id: branch.branch_id,
    branch_name: branch.branch_name,
    branch_code: branch.branch_code,
    is_active: isActive,
    available: isActive,
    database: "connected",
    reason: isActive ? null : "Branch is currently inactive",
  };
};

const deleteBranch = async (branchId, actorUserId, actorBranchId) => {
  const existing = await branchRepository.findById(branchId);
  if (!existing) {
    throw new AppError("Branch not found", 404);
  }

  if (actorBranchId && Number(actorBranchId) === Number(branchId)) {
    throw new AppError("You cannot delete your own assigned branch.", 400);
  }

  const result = await branchRepository.deleteBranchCascade(branchId);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "BRANCH_DELETED",
    entityType: "branch",
    entityId: Number(branchId),
    details: {
      branch_name: existing.branch_name,
      branch_code: existing.branch_code,
      deleted_users_count: result.deleted_users_count,
    },
  });

  return {
    branch_id: Number(branchId),
    branch_name: existing.branch_name,
    branch_code: existing.branch_code,
    deleted_users_count: result.deleted_users_count,
  };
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
