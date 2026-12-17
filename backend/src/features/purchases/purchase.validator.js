const AppError = require("../../shared/errors/app-error");
const { isPlainObject, parsePositiveInt } = require("../../shared/utils/validators");
const {
  isValidDateString,
  parseNonNegativeNumber,
} = require("../products/product.validator");

const ALLOWED_PURCHASE_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "ordered",
  "partially_received",
  "received",
  "cancelled",
];

const validateGetPurchasesQuery = (req, res, next) => {
  const { branch_id, supplier_id, status } = req.query;
  const filters = {};

  if (branch_id !== undefined && branch_id !== "") {
    const parsed = parsePositiveInt(branch_id);
    if (!parsed) return next(new AppError("Invalid branch_id query parameter.", 400));
    filters.branchId = parsed;
  }

  if (supplier_id !== undefined && supplier_id !== "") {
    const parsed = parsePositiveInt(supplier_id);
    if (!parsed) return next(new AppError("Invalid supplier_id query parameter.", 400));
    filters.supplierId = parsed;
  }

  if (status !== undefined && status !== "") {
    const norm = String(status).trim().toLowerCase();
    if (!ALLOWED_PURCHASE_STATUSES.includes(norm)) {
      return next(new AppError("Invalid purchase status query parameter.", 400));
    }
    filters.status = norm;
  }

  req.validatedQuery = filters;
  return next();
};

const validateCreatePurchase = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = {};

  if (req.body.branch_id !== undefined) {
    const branchId = parsePositiveInt(req.body.branch_id);
    if (!branchId) errors.push("A valid branch_id is required.");
    else sanitized.branch_id = branchId;
  }

  const supplierId = parsePositiveInt(req.body.supplier_id);
  if (!supplierId) errors.push("A valid supplier_id is required.");
  else sanitized.supplier_id = supplierId;

  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 1000) {
      errors.push("notes must be a string up to 1000 characters.");
    } else {
      sanitized.notes = req.body.notes.trim();
    }
  }

  if (!Array.isArray(req.body.items) || req.body.items.length === 0) {
    errors.push("items must be a non-empty array.");
  } else {
    const seenMedicines = new Set();
    sanitized.items = req.body.items.map((item, idx) => {
      if (!isPlainObject(item)) {
        errors.push(`items[${idx}] must be an object.`);
        return null;
      }
      const medId = parsePositiveInt(item.medicine_id);
      const qty = parsePositiveInt(item.quantity);
      const unitCost = parseNonNegativeNumber(item.unit_cost);

      if (!medId) errors.push(`items[${idx}].medicine_id must be a positive integer.`);
      else if (seenMedicines.has(medId)) {
        errors.push(`Duplicate medicine_id ${medId} in purchase items.`);
      } else {
        seenMedicines.add(medId);
      }

      if (!qty) errors.push(`items[${idx}].quantity must be a positive integer.`);
      if (unitCost === null) errors.push(`items[${idx}].unit_cost must be a non-negative number.`);

      let publicPrice = null;
      if (item.public_price !== undefined && item.public_price !== null) {
        publicPrice = parseNonNegativeNumber(item.public_price);
        if (publicPrice === null || publicPrice <= 0) {
          errors.push(`items[${idx}].public_price must be greater than 0.`);
        }
      }

      let discountPercent = 0;
      if (item.discount_percent !== undefined && item.discount_percent !== null) {
        const parsedDisc = parseNonNegativeNumber(item.discount_percent);
        if (parsedDisc === null || parsedDisc >= 100) {
          errors.push(`items[${idx}].discount_percent must be >= 0 and < 100.`);
        } else {
          discountPercent = parsedDisc;
        }
      }

      let bonusQty = 0;
      if (item.bonus_quantity !== undefined && item.bonus_quantity !== null) {
        const parsedBonus = Number(item.bonus_quantity);
        if (!Number.isInteger(parsedBonus) || parsedBonus < 0 || parsedBonus > 100000) {
          errors.push(`items[${idx}].bonus_quantity must be a non-negative integer.`);
        } else {
          bonusQty = parsedBonus;
        }
      }

      return {
        medicine_id: medId,
        quantity: qty,
        unit_cost: unitCost,
        ...(publicPrice !== null && { public_price: publicPrice }),
        discount_percent: discountPercent,
        bonus_quantity: bonusQty,
      };
    });
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateReceivePurchase = (req, res, next) => {
  if (!isPlainObject(req.body) || !Array.isArray(req.body.items) || req.body.items.length === 0) {
    return next(
      new AppError("Validation failed", 400, ["items must be a non-empty array."]),
    );
  }

  const errors = [];
  const today = new Date().toISOString().slice(0, 10);

  const sanitizedItems = req.body.items.map((item, idx) => {
    if (!isPlainObject(item)) {
      errors.push(`items[${idx}] must be an object.`);
      return null;
    }

    const itemId = parsePositiveInt(item.purchase_item_id);
    const receivedQty = parsePositiveInt(item.received_quantity);
    if (!itemId) errors.push(`items[${idx}].purchase_item_id must be a positive integer.`);
    if (!receivedQty) errors.push(`items[${idx}].received_quantity must be a positive integer.`);

    let batchNumber = "";
    if (typeof item.batch_number !== "string" || !item.batch_number.trim()) {
      errors.push(`items[${idx}].batch_number is required.`);
    } else if (item.batch_number.trim().length > 100) {
      errors.push(`items[${idx}].batch_number must not exceed 100 characters.`);
    } else {
      batchNumber = item.batch_number.trim();
    }

    let expiryDate = "";
    if (!isValidDateString(item.expiry_date)) {
      errors.push(`items[${idx}].expiry_date must be a valid YYYY-MM-DD date.`);
    } else if (item.expiry_date.trim() <= today) {
      errors.push(`items[${idx}].expiry_date must be a future date (cannot receive expired batch).`);
    } else {
      expiryDate = item.expiry_date.trim();
    }

    let sellingPrice = null;
    if (item.selling_price !== undefined) {
      sellingPrice = parseNonNegativeNumber(item.selling_price);
      if (sellingPrice === null || sellingPrice <= 0) {
        errors.push(`items[${idx}].selling_price must be greater than 0.`);
      }
    }

    let publicPrice = null;
    if (item.public_price !== undefined && item.public_price !== null) {
      publicPrice = parseNonNegativeNumber(item.public_price);
      if (publicPrice === null || publicPrice <= 0) {
        errors.push(`items[${idx}].public_price must be greater than 0.`);
      }
    }

    let discountPercent;
    if (item.discount_percent !== undefined && item.discount_percent !== null) {
      const parsedDisc = parseNonNegativeNumber(item.discount_percent);
      if (parsedDisc === null || parsedDisc >= 100) {
        errors.push(`items[${idx}].discount_percent must be >= 0 and < 100.`);
      } else {
        discountPercent = parsedDisc;
      }
    }

    let bonusQuantity = 0;
    if (item.bonus_quantity !== undefined && item.bonus_quantity !== null) {
      const parsedBonus = Number(item.bonus_quantity);
      if (!Number.isInteger(parsedBonus) || parsedBonus < 0 || parsedBonus > 100000) {
        errors.push(`items[${idx}].bonus_quantity must be a non-negative integer.`);
      } else {
        bonusQuantity = parsedBonus;
      }
    }

    let invoicedUnitCost;
    if (item.invoiced_unit_cost !== undefined && item.invoiced_unit_cost !== null) {
      const parsedInvCost = parseNonNegativeNumber(item.invoiced_unit_cost);
      if (parsedInvCost === null) {
        errors.push(`items[${idx}].invoiced_unit_cost must be a non-negative number.`);
      } else {
        invoicedUnitCost = parsedInvCost;
      }
    }

    const managerOverride = item.manager_override === true;

    return {
      purchase_item_id: itemId,
      received_quantity: receivedQty,
      batch_number: batchNumber,
      expiry_date: expiryDate,
      ...(sellingPrice !== null && { selling_price: sellingPrice }),
      ...(publicPrice !== null && { public_price: publicPrice }),
      ...(discountPercent !== undefined && { discount_percent: discountPercent }),
      ...(bonusQuantity > 0 && { bonus_quantity: bonusQuantity }),
      ...(invoicedUnitCost !== undefined && { invoiced_unit_cost: invoicedUnitCost }),
      ...(managerOverride && { manager_override: true }),
    };
  });

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = { items: sanitizedItems };
  return next();
};

const ALLOWED_SUPPLIER_RETURN_REASONS = [
  "near_expiry",
  "expired",
  "damaged",
  "wrong_item",
  "overstock",
  "recall",
  "other",
];

const validateGetSupplierReturnsQuery = (req, res, next) => {
  const { branch_id, supplier_id, limit } = req.query;
  const filters = { limit: 100 };

  if (branch_id !== undefined && branch_id !== "") {
    const parsed = parsePositiveInt(branch_id);
    if (!parsed) return next(new AppError("Invalid branch_id query parameter.", 400));
    filters.branchId = parsed;
  }

  if (supplier_id !== undefined && supplier_id !== "") {
    const parsed = parsePositiveInt(supplier_id);
    if (!parsed) return next(new AppError("Invalid supplier_id query parameter.", 400));
    filters.supplierId = parsed;
  }

  if (limit !== undefined && limit !== "") {
    const parsedLimit = parsePositiveInt(limit);
    if (!parsedLimit || parsedLimit > 500) {
      return next(new AppError("limit must be between 1 and 500.", 400));
    }
    filters.limit = parsedLimit;
  }

  req.validatedQuery = filters;
  return next();
};

const validateCreateSupplierReturn = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = { items: [] };

  if (req.body.branch_id !== undefined && req.body.branch_id !== "") {
    const branchId = parsePositiveInt(req.body.branch_id);
    if (!branchId) errors.push("A valid branch_id is required.");
    else sanitized.branch_id = branchId;
  }

  const supplierId = parsePositiveInt(req.body.supplier_id);
  if (!supplierId) errors.push("A valid supplier_id is required.");
  else sanitized.supplier_id = supplierId;

  if (req.body.purchase_id !== undefined && req.body.purchase_id !== null && req.body.purchase_id !== "") {
    const purchaseId = parsePositiveInt(req.body.purchase_id);
    if (!purchaseId) errors.push("purchase_id must be a positive integer.");
    else sanitized.purchase_id = purchaseId;
  } else {
    sanitized.purchase_id = null;
  }

  const reason = typeof req.body.reason === "string" ? req.body.reason.trim().toLowerCase() : "near_expiry";
  if (!ALLOWED_SUPPLIER_RETURN_REASONS.includes(reason)) {
    errors.push(`reason must be one of: ${ALLOWED_SUPPLIER_RETURN_REASONS.join(", ")}.`);
  } else {
    sanitized.reason = reason;
  }

  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 500) {
      errors.push("notes must be a string up to 500 characters.");
    } else {
      sanitized.notes = req.body.notes.trim() || null;
    }
  } else {
    sanitized.notes = null;
  }

  if (!Array.isArray(req.body.items) || req.body.items.length === 0) {
    errors.push("items must be a non-empty array.");
  } else if (req.body.items.length > 100) {
    errors.push("items cannot exceed 100 entries per supplier return.");
  } else {
    const seen = new Set();
    req.body.items.forEach((raw, idx) => {
      if (!isPlainObject(raw)) {
        errors.push(`items[${idx}] must be an object.`);
        return;
      }
      const batchId = parsePositiveInt(raw.batch_id);
      if (!batchId) {
        errors.push(`items[${idx}].batch_id must be a positive integer.`);
        return;
      }
      if (seen.has(batchId)) {
        errors.push(`Duplicate batch_id ${batchId} in supplier return items.`);
        return;
      }
      seen.add(batchId);

      const qty = parsePositiveInt(raw.quantity);
      if (!qty) {
        errors.push(`items[${idx}].quantity must be a positive integer.`);
        return;
      }

      let unitCost = null;
      if (raw.unit_cost !== undefined && raw.unit_cost !== null && raw.unit_cost !== "") {
        unitCost = parseNonNegativeNumber(raw.unit_cost);
        if (unitCost === null) {
          errors.push(`items[${idx}].unit_cost must be a non-negative number.`);
          return;
        }
      }

      sanitized.items.push({
        batch_id: batchId,
        quantity: qty,
        ...(unitCost !== null && { unit_cost: unitCost }),
      });
    });
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

module.exports = {
  validateGetPurchasesQuery,
  validateCreatePurchase,
  validateReceivePurchase,
  validateGetSupplierReturnsQuery,
  validateCreateSupplierReturn,
};
