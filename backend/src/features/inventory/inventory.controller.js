const inventoryService = require("./inventory.service");

const getInventory = async (req, res) => {
  const items = await inventoryService.getInventory(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Inventory retrieved successfully.",
    count: items.length,
    data: items,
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

module.exports = {
  getInventory,
  getMovements,
  adjustInventory,
};
