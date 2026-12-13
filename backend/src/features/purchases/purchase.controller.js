const purchaseService = require("./purchase.service");

const getPurchases = async (req, res) => {
  const purchases = await purchaseService.getPurchases(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Purchase orders retrieved successfully.",
    count: purchases.length,
    data: purchases,
  });
};

const getPurchaseById = async (req, res) => {
  const purchase = await purchaseService.getPurchaseById(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Purchase order retrieved successfully.",
    data: purchase,
  });
};

const createPurchase = async (req, res) => {
  const purchase = await purchaseService.createPurchase(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Purchase order created successfully.",
    data: purchase,
  });
};

const approvePurchase = async (req, res) => {
  const purchase = await purchaseService.approvePurchase(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Purchase order approved successfully.",
    data: purchase,
  });
};

const rejectPurchase = async (req, res) => {
  const purchase = await purchaseService.rejectPurchase(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Purchase order rejected successfully.",
    data: purchase,
  });
};

const cancelPurchase = async (req, res) => {
  const purchase = await purchaseService.cancelPurchase(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Purchase order cancelled successfully.",
    data: purchase,
  });
};

const receivePurchase = async (req, res) => {
  const purchase = await purchaseService.receivePurchase(
    req.params.id,
    req.body.items,
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "Purchase stock received successfully.",
    data: purchase,
  });
};

const getSupplierReturns = async (req, res) => {
  const returns = await purchaseService.getSupplierReturns(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Supplier returns retrieved successfully.",
    count: returns.length,
    data: returns,
  });
};

const createSupplierReturn = async (req, res) => {
  const result = await purchaseService.createSupplierReturn(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "Supplier return recorded successfully.",
    data: result,
  });
};

module.exports = {
  getPurchases,
  getPurchaseById,
  createPurchase,
  approvePurchase,
  rejectPurchase,
  cancelPurchase,
  receivePurchase,
  getSupplierReturns,
  createSupplierReturn,
};
