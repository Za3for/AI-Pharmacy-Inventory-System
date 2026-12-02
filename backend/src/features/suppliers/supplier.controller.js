const supplierService = require("./supplier.service");

const getSuppliers = async (req, res) => {
  const suppliers = await supplierService.getSuppliers(req.validatedQuery);
  return res.status(200).json({
    success: true,
    message: "Suppliers retrieved successfully.",
    count: suppliers.length,
    data: suppliers,
  });
};

const getSupplierById = async (req, res) => {
  const supplier = await supplierService.getSupplierById(req.params.id);
  return res.status(200).json({
    success: true,
    message: "Supplier retrieved successfully.",
    data: supplier,
  });
};

const createSupplier = async (req, res) => {
  const supplier = await supplierService.createSupplier(req.body, req.user.userId);
  return res.status(201).json({
    success: true,
    message: "Supplier created successfully.",
    data: supplier,
  });
};

const updateSupplier = async (req, res) => {
  const supplier = await supplierService.updateSupplier(
    req.params.id,
    req.body,
    req.user.userId,
  );
  return res.status(200).json({
    success: true,
    message: "Supplier updated successfully.",
    data: supplier,
  });
};

const updateSupplierStatus = async (req, res) => {
  const supplier = await supplierService.updateSupplierStatus(
    req.params.id,
    req.body.is_active,
    req.user.userId,
  );
  return res.status(200).json({
    success: true,
    message: `Supplier ${req.body.is_active ? "activated" : "deactivated"} successfully.`,
    data: supplier,
  });
};

module.exports = {
  getSuppliers,
  getSupplierById,
  createSupplier,
  updateSupplier,
  updateSupplierStatus,
};
