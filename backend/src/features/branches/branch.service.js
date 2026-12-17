const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const { encryptSecret } = require("../../shared/utils/crypto-secrets");
const branchRepository = require("./branch.repository");

const formatBranch = (branch) => {
  const safe = { ...branch };
  delete safe.eta_client_secret_enc;
  delete safe.eta_client_secret;
  return {
    ...safe,
    is_active: Boolean(branch.is_active),
    has_eta_secret: Boolean(branch.has_eta_secret || branch.eta_client_secret_enc),
    user_count: Number(branch.user_count || 0),
  };
};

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

  const dbPayload = { ...branchData };
  if (Object.prototype.hasOwnProperty.call(dbPayload, "eta_client_secret")) {
    dbPayload.eta_client_secret_enc = encryptSecret(dbPayload.eta_client_secret);
    delete dbPayload.eta_client_secret;
  }

  const branchId = await branchRepository.createBranch(dbPayload);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "BRANCH_CREATED",
    entityType: "branch",
    entityId: branchId,
    details: {
      branch_name: branchData.branch_name,
      branch_code: branchData.branch_code,
      tax_registration_no: branchData.tax_registration_no ?? null,
      gln_code: branchData.gln_code ?? null,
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

  const dbUpdates = { ...updates };
  const auditDetails = { ...updates };
  if (Object.prototype.hasOwnProperty.call(dbUpdates, "eta_client_secret")) {
    dbUpdates.eta_client_secret_enc = encryptSecret(dbUpdates.eta_client_secret);
    delete dbUpdates.eta_client_secret;
    auditDetails.eta_client_secret = dbUpdates.eta_client_secret_enc ? "[ENCRYPTED_UPDATED]" : "[CLEARED]";
  }

  await branchRepository.updateBranch(branchId, dbUpdates);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "BRANCH_UPDATED",
    entityType: "branch",
    entityId: branchId,
    details: auditDetails,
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
