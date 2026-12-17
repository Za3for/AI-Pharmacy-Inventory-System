const productService = require("./product.service");

const getCategories = async (req, res) => {
  const categories = await productService.getCategories();
  return res.status(200).json({
    success: true,
    message: "Categories retrieved successfully.",
    count: categories.length,
    data: categories,
  });
};

const createCategory = async (req, res) => {
  const category = await productService.createCategory(req.body, req.user.userId);
  return res.status(201).json({
    success: true,
    message: "Category created successfully.",
    data: category,
  });
};

const updateCategory = async (req, res) => {
  const category = await productService.updateCategory(
    req.params.id,
    req.body,
    req.user.userId,
  );
  return res.status(200).json({
    success: true,
    message: "Category updated successfully.",
    data: category,
  });
};

const getMedicines = async (req, res) => {
  const result = await productService.getMedicines(req.validatedQuery);
  return res.status(200).json({
    success: true,
    message: "Medicines retrieved successfully.",
    count: result.items.length,
    pagination: result.pagination,
    data: result.items,
  });
};

const lookupBarcode = async (req, res) => {
  const match = await productService.lookupBarcode(req.params.code);
  return res.status(200).json({
    success: true,
    message: "Barcode matched successfully.",
    data: match,
  });
};

const getMedicineById = async (req, res) => {
  const medicine = await productService.getMedicineById(req.params.id);
  return res.status(200).json({
    success: true,
    message: "Medicine retrieved successfully.",
    data: medicine,
  });
};

const createMedicine = async (req, res) => {
  const medicine = await productService.createMedicine(req.body, req.user.userId);
  return res.status(201).json({
    success: true,
    message: "Medicine created successfully.",
    data: medicine,
  });
};

const updateMedicine = async (req, res) => {
  const medicine = await productService.updateMedicine(
    req.params.id,
    req.body,
    req.user.userId,
  );
  return res.status(200).json({
    success: true,
    message: "Medicine updated successfully.",
    data: medicine,
  });
};

const updateMedicineStatus = async (req, res) => {
  const medicine = await productService.updateMedicineStatus(
    req.params.id,
    req.body.is_active,
    req.user.userId,
  );
  return res.status(200).json({
    success: true,
    message: `Medicine ${req.body.is_active ? "activated" : "deactivated"} successfully.`,
    data: medicine,
  });
};

const getBatches = async (req, res) => {
  const batches = await productService.getBatches(req.validatedQuery);
  return res.status(200).json({
    success: true,
    message: "Batches retrieved successfully.",
    count: batches.length,
    data: batches,
  });
};

const getBatchById = async (req, res) => {
  const batch = await productService.getBatchById(req.params.id);
  return res.status(200).json({
    success: true,
    message: "Batch retrieved successfully.",
    data: batch,
  });
};

const createBatch = async (req, res) => {
  const batch = await productService.createBatch(req.body, req.user.userId);
  return res.status(201).json({
    success: true,
    message: "Batch created successfully.",
    data: batch,
  });
};

const updateBatch = async (req, res) => {
  const batch = await productService.updateBatch(
    req.params.id,
    req.body,
    req.user.userId,
  );
  return res.status(200).json({
    success: true,
    message: "Batch updated successfully.",
    data: batch,
  });
};

const getUoms = async (req, res) => {
  const medicineId = req.params.id
    ? Number(req.params.id)
    : req.query.medicine_id
      ? Number(req.query.medicine_id)
      : null;
  const barcode = req.query.barcode ? String(req.query.barcode).trim() : null;
  const uoms = await productService.getUoms({ medicineId, barcode });
  return res.status(200).json({
    success: true,
    message: "Units of measure retrieved successfully.",
    count: uoms.length,
    data: uoms,
  });
};

const createMedicineUom = async (req, res) => {
  const uom = await productService.createMedicineUom(
    Number(req.params.id),
    req.body,
    req.user.userId,
  );
  return res.status(201).json({
    success: true,
    message: "Unit of measure created successfully.",
    data: uom,
  });
};

const deleteMedicineUom = async (req, res) => {
  const result = await productService.deleteMedicineUom(Number(req.params.id), req.user.userId);
  return res.status(200).json({
    success: true,
    message: "Unit of measure deleted successfully.",
    data: result,
  });
};

const getMedicineAlternatives = async (req, res) => {
  const result = await productService.getMedicineAlternatives(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Medicine alternatives retrieved successfully.",
    data: result,
  });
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
