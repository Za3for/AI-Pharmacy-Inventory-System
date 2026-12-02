const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const productRepository = require("./product.repository");

const formatMedicine = (med) => ({
  ...med,
  is_active: Boolean(med.is_active),
  minimum_stock: Number(med.minimum_stock),
});

const formatBatch = (batch) => ({
  ...batch,
  purchase_price: Number(batch.purchase_price),
  selling_price: Number(batch.selling_price),
  is_expired: Boolean(batch.is_expired),
});

// --- Categories ---

const getCategories = async () => {
  const rows = await productRepository.findAllCategories();
  return rows.map((r) => ({ ...r, medicine_count: Number(r.medicine_count || 0) }));
};

const createCategory = async (data, actorUserId) => {
  const existing = await productRepository.findCategoryByName(data.category_name);
  if (existing) {
    throw new AppError("Category name already exists", 409);
  }
  const categoryId = await productRepository.createCategory(data);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "CATEGORY_CREATED",
    entityType: "category",
    entityId: categoryId,
    details: data,
  });
  return productRepository.findCategoryById(categoryId);
};

const updateCategory = async (categoryId, updates, actorUserId) => {
  const existing = await productRepository.findCategoryById(categoryId);
  if (!existing) throw new AppError("Category not found", 404);

  if (updates.category_name && updates.category_name !== existing.category_name) {
    const dup = await productRepository.findCategoryByName(updates.category_name);
    if (dup) throw new AppError("Category name already exists", 409);
  }

  await productRepository.updateCategory(categoryId, updates);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "CATEGORY_UPDATED",
    entityType: "category",
    entityId: categoryId,
    details: updates,
  });
  return productRepository.findCategoryById(categoryId);
};

// --- Medicines ---

const getMedicines = async (filters) => {
  const rows = await productRepository.findAllMedicines(filters);
  return rows.map(formatMedicine);
};

const getMedicineById = async (medicineId) => {
  const medicine = await productRepository.findMedicineById(medicineId);
  if (!medicine) throw new AppError("Medicine not found", 404);

  const batches = await productRepository.findAllBatches({ medicineId });
  return {
    ...formatMedicine(medicine),
    batches: batches.map(formatBatch),
  };
};

const createMedicine = async (data, actorUserId) => {
  if (data.category_id) {
    const category = await productRepository.findCategoryById(data.category_id);
    if (!category) throw new AppError("Category not found", 400);
  }

  if (data.barcode) {
    const dupBarcode = await productRepository.findMedicineByBarcode(data.barcode);
    if (dupBarcode) throw new AppError("Barcode already exists", 409);
  }

  const medicineId = await productRepository.createMedicine(data);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "MEDICINE_CREATED",
    entityType: "medicine",
    entityId: medicineId,
    details: { medicine_name: data.medicine_name, barcode: data.barcode ?? null },
  });

  return formatMedicine(await productRepository.findMedicineById(medicineId));
};

const updateMedicine = async (medicineId, updates, actorUserId) => {
  const existing = await productRepository.findMedicineById(medicineId);
  if (!existing) throw new AppError("Medicine not found", 404);

  if (updates.category_id) {
    const category = await productRepository.findCategoryById(updates.category_id);
    if (!category) throw new AppError("Category not found", 400);
  }

  if (updates.barcode && updates.barcode !== existing.barcode) {
    const dup = await productRepository.findMedicineByBarcode(updates.barcode);
    if (dup) throw new AppError("Barcode already exists", 409);
  }

  await productRepository.updateMedicine(medicineId, updates);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "MEDICINE_UPDATED",
    entityType: "medicine",
    entityId: medicineId,
    details: updates,
  });

  return formatMedicine(await productRepository.findMedicineById(medicineId));
};

const updateMedicineStatus = async (medicineId, isActive, actorUserId) => {
  const existing = await productRepository.findMedicineById(medicineId);
  if (!existing) throw new AppError("Medicine not found", 404);

  await productRepository.updateMedicine(medicineId, { is_active: isActive });
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "MEDICINE_STATUS_UPDATED",
    entityType: "medicine",
    entityId: medicineId,
    details: { is_active: isActive },
  });

  return formatMedicine(await productRepository.findMedicineById(medicineId));
};

// --- Batches ---

const getBatches = async (filters) => {
  const rows = await productRepository.findAllBatches(filters);
  return rows.map(formatBatch);
};

const getBatchById = async (batchId) => {
  const batch = await productRepository.findBatchById(batchId);
  if (!batch) throw new AppError("Batch not found", 404);
  return formatBatch(batch);
};

const createBatch = async (data, actorUserId) => {
  const medicine = await productRepository.findMedicineById(data.medicine_id);
  if (!medicine || !medicine.is_active) {
    throw new AppError("Medicine not found or inactive", 400);
  }

  const dup = await productRepository.findBatchByMedicineAndNumber(
    data.medicine_id,
    data.batch_number,
  );
  if (dup) {
    throw new AppError("Batch number already exists for this medicine", 409);
  }

  const batchId = await productRepository.createBatch(data);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "BATCH_CREATED",
    entityType: "batch",
    entityId: batchId,
    details: {
      medicine_id: data.medicine_id,
      batch_number: data.batch_number,
      expiry_date: data.expiry_date,
    },
  });

  return formatBatch(await productRepository.findBatchById(batchId));
};

const updateBatch = async (batchId, updates, actorUserId) => {
  const existing = await productRepository.findBatchById(batchId);
  if (!existing) throw new AppError("Batch not found", 404);

  await productRepository.updateBatch(batchId, updates);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "BATCH_UPDATED",
    entityType: "batch",
    entityId: batchId,
    details: updates,
  });

  return formatBatch(await productRepository.findBatchById(batchId));
};

module.exports = {
  getCategories,
  createCategory,
  updateCategory,
  getMedicines,
  getMedicineById,
  createMedicine,
  updateMedicine,
  updateMedicineStatus,
  getBatches,
  getBatchById,
  createBatch,
  updateBatch,
};
