const inventoryService = require("./inventory.service");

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

const getReturnWindowBatches = async (req, res) => {
  const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
  const minDays = req.query.min_days ? Number(req.query.min_days) : 90;
  const maxDays = req.query.max_days ? Number(req.query.max_days) : 180;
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
  const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
  const idleDays = req.query.idle_days ? Number(req.query.idle_days) : 90;
  const items = await inventoryService.getDeadStockItems({ branchId, idleDays }, req.user);
  return res.status(200).json({
    success: true,
    message: "Dead stock items retrieved successfully.",
    count: items.length,
    data: items,
  });
};

const getBlindCycleCountTasks = async (req, res) => {
  const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
  const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit))) : 50;
  const items = await inventoryService.getBlindCycleCountTasks({ branchId, limit }, req.user);
  return res.status(200).json({
    success: true,
    message: "Blind Class-A cycle count tasks retrieved successfully.",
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
};
