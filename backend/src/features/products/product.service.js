const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const { withTransaction } = require("../../shared/utils/branch-scope");
const productRepository = require("./product.repository");

const formatMedicine = (med) => ({
  ...med,
  is_active: Boolean(med.is_active),
  minimum_stock: Number(med.minimum_stock),
  removal_days_before_expiry: Number(med.removal_days_before_expiry || 0),
});

const formatUom = (u) => ({
  ...u,
  conversion_factor: Number(u.conversion_factor),
  is_purchase_default: Boolean(u.is_purchase_default),
  is_sale_default: Boolean(u.is_sale_default),
  is_active: Boolean(u.is_active),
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

const getMedicines = async (filters = {}) => {
  const rows = await productRepository.findAllMedicines(filters);
  const formatted = rows.map(formatMedicine);
  const hasCountFn = typeof productRepository.countMedicines === "function";
  const page = Number(filters.page || 1);
  const limit = Number(filters.limit || 100);
  const total = hasCountFn ? await productRepository.countMedicines(filters) : formatted.length;
  return {
    items: formatted,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

const lookupBarcode = async (rawCode) => {
  const code = String(rawCode || "").trim();
  if (!code || code.length > 100) {
    throw new AppError("Invalid barcode parameter.", 400);
  }
  const uom = await productRepository.findUomByBarcode(code);
  if (uom) {
    const med = await productRepository.findMedicineById(uom.medicine_id);
    if (med) {
      return {
        match_type: "uom",
        medicine: formatMedicine(med),
        uom: formatUom(uom),
      };
    }
  }
  const med = await productRepository.findMedicineFullByBarcode(code);
  if (med) {
    return {
      match_type: "medicine",
      medicine: formatMedicine(med),
      uom: null,
    };
  }
  throw new AppError("No medicine or pack UoM matched this barcode.", 404);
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
    if (typeof productRepository.findUomByBarcode === "function") {
      const dupUom = await productRepository.findUomByBarcode(data.barcode);
      if (dupUom) throw new AppError("Barcode is already assigned to a medicine UoM", 409);
    }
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
    if (typeof productRepository.findUomByBarcode === "function") {
      const dupUom = await productRepository.findUomByBarcode(updates.barcode);
      if (dupUom) throw new AppError("Barcode is already assigned to a medicine UoM", 409);
    }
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

// --- Medicine UoMs ---

const getUoms = async (filters = {}) => {
  const rows = await productRepository.findUoms(filters);
  return rows.map(formatUom);
};

const createMedicineUom = async (medicineId, data, actorUserId) => {
  const med = await productRepository.findMedicineById(medicineId);
  if (!med) throw new AppError("Medicine not found", 404);

  if (data.barcode) {
    const dupMed = await productRepository.findMedicineByBarcode(data.barcode);
    if (dupMed) {
      throw new AppError("Barcode is already assigned to a medicine", 409);
    }
    const dupUom = await productRepository.findUomByBarcode(data.barcode);
    if (dupUom) {
      throw new AppError("Barcode is already assigned to another UoM", 409);
    }
  }

  const uomId = await withTransaction(pool, async (conn) => {
    if (data.is_purchase_default) {
      await productRepository.clearUomDefaultTx(conn, medicineId, "is_purchase_default");
    }
    if (data.is_sale_default) {
      await productRepository.clearUomDefaultTx(conn, medicineId, "is_sale_default");
    }
    const insertedId = await productRepository.createUomTx(conn, {
      medicine_id: medicineId,
      ...data,
    });
    await auditLogger.logAudit(
      {
        userId: actorUserId,
        action: "MEDICINE_UOM_CREATED",
        entityType: "medicine_uom",
        entityId: insertedId,
        details: { medicine_id: medicineId, ...data },
      },
      conn,
    );
    return insertedId;
  });

  return formatUom(await productRepository.findUomById(uomId));
};

const deleteMedicineUom = async (uomId, actorUserId) => {
  const existing = await productRepository.findUomById(uomId);
  if (!existing) throw new AppError("UoM not found", 404);

  await productRepository.deleteUom(uomId);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "MEDICINE_UOM_DELETED",
    entityType: "medicine_uom",
    entityId: uomId,
    details: { medicine_id: existing.medicine_id, uom_name: existing.uom_name },
  });
  return { deleted: true, uom_id: Number(uomId) };
};

const getMedicineAlternatives = async (medicineId, user) => {
  const branchId = user && user.roleName !== "admin" ? user.branchId || null : null;
  const result = await productRepository.findMedicineAlternatives(Number(medicineId), branchId);
  if (!result) throw new AppError("Medicine not found", 404);
  return result;
};

module.exports = {
  getCategories,
  createCategory,
  updateCategory,
  getMedicines,
  lookupBarcode,
  getMedicineById,
  getMedicineAlternatives,
  createMedicine,
  updateMedicine,
  updateMedicineStatus,
  getBatches,
  getBatchById,
  createBatch,
  updateBatch,
  getUoms,
  createMedicineUom,
  deleteMedicineUom,
};
