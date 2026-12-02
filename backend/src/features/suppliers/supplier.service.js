const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const supplierRepository = require("./supplier.repository");

const formatSupplier = (s) => ({
  ...s,
  is_active: Boolean(s.is_active),
});

const getSuppliers = async (filters) => {
  const rows = await supplierRepository.findAll(filters);
  return rows.map(formatSupplier);
};

const getSupplierById = async (supplierId) => {
  const supplier = await supplierRepository.findById(supplierId);
  if (!supplier) throw new AppError("Supplier not found", 404);
  return formatSupplier(supplier);
};

const createSupplier = async (data, actorUserId) => {
  const supplierId = await supplierRepository.createSupplier(data);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "SUPPLIER_CREATED",
    entityType: "supplier",
    entityId: supplierId,
    details: { supplier_name: data.supplier_name },
  });
  return getSupplierById(supplierId);
};

const updateSupplier = async (supplierId, updates, actorUserId) => {
  const existing = await supplierRepository.findById(supplierId);
  if (!existing) throw new AppError("Supplier not found", 404);

  await supplierRepository.updateSupplier(supplierId, updates);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "SUPPLIER_UPDATED",
    entityType: "supplier",
    entityId: supplierId,
    details: updates,
  });
  return getSupplierById(supplierId);
};

const updateSupplierStatus = async (supplierId, isActive, actorUserId) => {
  const existing = await supplierRepository.findById(supplierId);
  if (!existing) throw new AppError("Supplier not found", 404);

  await supplierRepository.updateSupplier(supplierId, { is_active: isActive });
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "SUPPLIER_STATUS_UPDATED",
    entityType: "supplier",
    entityId: supplierId,
    details: { is_active: isActive },
  });
  return getSupplierById(supplierId);
};

module.exports = {
  getSuppliers,
  getSupplierById,
  createSupplier,
  updateSupplier,
  updateSupplierStatus,
};
