const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const roleRepository = require("./role.repository");

const CORE_SYSTEM_ROLES = new Set([
  "admin",
  "manager",
  "pharmacist",
  "inventory_staff",
]);

const formatRole = (role) => ({
  ...role,
  user_count: Number(role.user_count || 0),
});

const getRoles = async () => {
  const roles = await roleRepository.findAll();
  return roles.map(formatRole);
};

const getRoleById = async (roleId) => {
  const role = await roleRepository.findById(roleId);
  if (!role) {
    throw new AppError("Role not found", 404);
  }
  return formatRole(role);
};

const createRole = async (roleData, actorUserId) => {
  const existing = await roleRepository.findByName(roleData.role_name);
  if (existing) {
    throw new AppError("Role name already exists", 409);
  }

  const roleId = await roleRepository.createRole(roleData);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "ROLE_CREATED",
    entityType: "role",
    entityId: roleId,
    details: roleData,
  });

  return getRoleById(roleId);
};

const updateRole = async (roleId, updates, actorUserId) => {
  const existing = await roleRepository.findById(roleId);
  if (!existing) {
    throw new AppError("Role not found", 404);
  }

  if (
    updates.role_name &&
    updates.role_name !== existing.role_name &&
    CORE_SYSTEM_ROLES.has(existing.role_name)
  ) {
    throw new AppError("Core system role names cannot be renamed.", 400);
  }

  if (updates.role_name && updates.role_name !== existing.role_name) {
    const duplicate = await roleRepository.findByName(updates.role_name);
    if (duplicate) {
      throw new AppError("Role name already exists", 409);
    }
  }

  await roleRepository.updateRole(roleId, updates);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "ROLE_UPDATED",
    entityType: "role",
    entityId: roleId,
    details: updates,
  });

  return getRoleById(roleId);
};

module.exports = {
  CORE_SYSTEM_ROLES,
  getRoles,
  getRoleById,
  createRole,
  updateRole,
};
