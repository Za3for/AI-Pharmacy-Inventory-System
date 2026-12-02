const saleService = require("./sale.service");

const getSales = async (req, res) => {
  const sales = await saleService.getSales(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Sales history retrieved successfully.",
    count: sales.length,
    data: sales,
  });
};

const recordSale = async (req, res) => {
  const receipt = await saleService.recordSale(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Sale recorded successfully.",
    data: receipt,
  });
};

const recordReturn = async (req, res) => {
  const result = await saleService.recordReturn(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Sale return recorded successfully.",
    data: result,
  });
};

module.exports = {
  getSales,
  recordSale,
  recordReturn,
};
