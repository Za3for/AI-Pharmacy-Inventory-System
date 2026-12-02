const roleService = require("./role.service");

const getRoles = async (req, res) => {
  const roles = await roleService.getRoles();
  return res.status(200).json({
    success: true,
    message: "Roles retrieved successfully.",
    count: roles.length,
    data: roles,
  });
};

const getRoleById = async (req, res) => {
  const role = await roleService.getRoleById(req.params.id);
  return res.status(200).json({
    success: true,
    message: "Role retrieved successfully.",
    data: role,
  });
};

const createRole = async (req, res) => {
  const role = await roleService.createRole(req.body, req.user.userId);
  return res.status(201).json({
    success: true,
    message: "Role created successfully.",
    data: role,
  });
};

const updateRole = async (req, res) => {
  const role = await roleService.updateRole(
    req.params.id,
    req.body,
    req.user.userId,
  );
  return res.status(200).json({
    success: true,
    message: "Role updated successfully.",
    data: role,
  });
};

module.exports = {
  getRoles,
  getRoleById,
  createRole,
  updateRole,
};
