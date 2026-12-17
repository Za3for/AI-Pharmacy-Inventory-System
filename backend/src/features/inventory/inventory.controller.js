const inventoryService = require("./inventory.service");
const inventoryImportService = require("./inventory-import.service");
const AppError = require("../../shared/errors/app-error");
const { parsePositiveInt } = require("../../shared/utils/validators");

const getInventory = async (req, res) => {
  const result = await inventoryService.getInventory(req.validatedQuery, req.user);
  if (result && !Array.isArray(result) && Array.isArray(result.items)) {
    return res.status(200).json({
      success: true,
      message: "Inventory retrieved successfully.",
      count: result.items.length,
      pagination: result.pagination,
      data: result.items,
    });
  }
  return res.status(200).json({
    success: true,
    message: "Inventory retrieved successfully.",
    count: result.length,
    data: result,
  });
};

const getMovements = async (req, res) => {
  const movements = await inventoryService.getMovements(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Stock movements retrieved successfully.",
    count: movements.length,
    data: movements,
  });
};

const adjustInventory = async (req, res) => {
  const result = await inventoryService.adjustInventory(req.body, req.user);
  return res.status(200).json({
    success: true,
    message: "Inventory adjusted successfully.",
    data: result,
  });
};

const getScraps = async (req, res) => {
  const scraps = await inventoryService.getScraps(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Scrap records retrieved successfully.",
    count: scraps.length,
    data: scraps,
  });
};

const createScrap = async (req, res) => {
  const result = await inventoryService.createScrap(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Inventory scrapped successfully.",
    data: result,
  });
};

const getCycleCounts = async (req, res) => {
  const counts = await inventoryService.getCycleCounts(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Cycle counts retrieved successfully.",
    count: counts.length,
    data: counts,
  });
};

const createCycleCount = async (req, res) => {
  const result = await inventoryService.createCycleCount(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Cycle count applied successfully.",
    data: result,
  });
};

const getOrderpoints = async (req, res) => {
  const rules = await inventoryService.getOrderpoints(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Orderpoint rules retrieved successfully.",
    count: rules.length,
    data: rules,
  });
};

const upsertOrderpoint = async (req, res) => {
  const rule = await inventoryService.upsertOrderpoint(req.body, req.user);
  return res.status(200).json({
    success: true,
    message: "Orderpoint rule saved successfully.",
    data: rule,
  });
};

const deleteOrderpoint = async (req, res) => {
  const result = await inventoryService.deleteOrderpoint(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Orderpoint rule deleted successfully.",
    data: result,
  });
};

const getBranchLocations = async (req, res) => {
  const locations = await inventoryService.getBranchLocations(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Branch locations retrieved successfully.",
    count: locations.length,
    data: locations,
  });
};

const createBranchLocation = async (req, res) => {
  const location = await inventoryService.createBranchLocation(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Branch location created successfully.",
    data: location,
  });
};

const getLocationStock = async (req, res) => {
  const stock = await inventoryService.getLocationStock(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Location stock retrieved successfully.",
    count: stock.length,
    data: stock,
  });
};

const getLocationMoves = async (req, res) => {
  const moves = await inventoryService.getLocationMoves(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Location moves retrieved successfully.",
    count: moves.length,
    data: moves,
  });
};

const moveLocationStock = async (req, res) => {
  const move = await inventoryService.moveLocationStock(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Stock moved between locations successfully.",
    data: move,
  });
};

const parseOptionalPosInt = (raw, name, max = null) => {
  if (raw === undefined || raw === "") return null;
  const parsed = parsePositiveInt(raw);
  if (!parsed || (max !== null && parsed > max)) {
    throw new AppError(`Invalid ${name} query parameter.`, 400);
  }
  return parsed;
};

const getReturnWindowBatches = async (req, res) => {
  const branchId = parseOptionalPosInt(req.query.branch_id, "branch_id");
  const minDays = parseOptionalPosInt(req.query.min_days, "min_days", 3650) ?? 90;
  const maxDays = parseOptionalPosInt(req.query.max_days, "max_days", 3650) ?? 180;
  if (minDays > maxDays) {
    throw new AppError("min_days cannot exceed max_days.", 400);
  }
  const items = await inventoryService.getReturnWindowBatches(
    { branchId, minDays, maxDays },
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "Distributor return-window batches retrieved successfully.",
    count: items.length,
    data: items,
  });
};

const getDeadStockItems = async (req, res) => {
  const branchId = parseOptionalPosInt(req.query.branch_id, "branch_id");
  const idleDays = parseOptionalPosInt(req.query.idle_days, "idle_days", 3650) ?? 90;
  const page = parseOptionalPosInt(req.query.page, "page", 10000) ?? 1;
  const limit = parseOptionalPosInt(req.query.limit, "limit", 200) ?? 50;
  const offset = (page - 1) * limit;
  const items = await inventoryService.getDeadStockItems({ branchId, idleDays, limit, offset }, req.user);
  return res.status(200).json({
    success: true,
    message: "Dead stock items retrieved successfully.",
    count: items.length,
    pagination: { page, limit, hasMore: items.length === limit },
    data: items,
  });
};

const getBlindCycleCountTasks = async (req, res) => {
  const branchId = parseOptionalPosInt(req.query.branch_id, "branch_id");
  const limit = parseOptionalPosInt(req.query.limit, "limit", 100) ?? 50;
  const items = await inventoryService.getBlindCycleCountTasks({ branchId, limit }, req.user);
  return res.status(200).json({
    success: true,
    message: "Blind Class-A cycle count tasks retrieved successfully.",
    count: items.length,
    data: items,
  });
};

const importExcel = async (req, res) => {
  if (!req.file || !req.file.buffer) {
    throw new AppError("Please upload a .csv or .xlsx file in field 'file'.", 400);
  }
  const branchId = parseOptionalPosInt(req.body?.branch_id ?? req.query?.branch_id, "branch_id");
  const mode = req.body?.mode ?? req.query?.mode ?? "preview";
  const force = String(req.body?.force ?? req.query?.force ?? "").toLowerCase() === "true";
  const result = await inventoryImportService.importOpeningStock(
    {
      buffer: req.file.buffer,
      fileName: req.file.originalname || "import.csv",
      branchId,
      mode,
      force,
    },
    req.user,
  );
  return res.status(mode === "commit" ? 201 : 200).json({
    success: true,
    message:
      result.mode === "commit"
        ? `Imported ${result.rows_committed} opening-stock row(s) successfully.`
        : `Preview generated: ${result.valid_count} valid, ${result.error_count} error(s).`,
    data: result,
  });
};

const getImportTemplate = async (_req, res) => {
  const csv = inventoryImportService.getCsvTemplate();
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="autonomix-opening-stock-template.csv"');
  return res.status(200).send(csv);
};

const getImportHistory = async (req, res) => {
  const branchId = parseOptionalPosInt(req.query.branch_id, "branch_id");
  const items = await inventoryImportService.getImportHistory(branchId, req.user);
  return res.status(200).json({
    success: true,
    message: "Import history retrieved successfully.",
    count: items.length,
    data: items,
  });
};

module.exports = {
  getInventory,
  getMovements,
  adjustInventory,
  getScraps,
  createScrap,
  getCycleCounts,
  createCycleCount,
  getOrderpoints,
  upsertOrderpoint,
  deleteOrderpoint,
  getBranchLocations,
  createBranchLocation,
  getLocationStock,
  getLocationMoves,
  moveLocationStock,
  getReturnWindowBatches,
  getDeadStockItems,
  getBlindCycleCountTasks,
  importExcel,
  getImportTemplate,
  getImportHistory,
};
