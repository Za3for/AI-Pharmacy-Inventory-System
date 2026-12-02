const AppError = require("../../shared/errors/app-error");
const { isPlainObject, parsePositiveInt } = require("../../shared/utils/validators");
const { parseNonNegativeNumber } = require("../products/product.validator");

const ALLOWED_TYPES = ["transfer", "purchase"];
const ALLOWED_STATUSES = ["pending", "approved", "rejected", "executed", "expired"];

const validateGetRecommendationsQuery = (req, res, next) => {
  const { branch_id, type, status } = req.query;
  const filters = {};

  if (branch_id !== undefined && branch_id !== "") {
    const parsed = parsePositiveInt(branch_id);
    if (!parsed) return next(new AppError("Invalid branch_id query parameter.", 400));
    filters.branchId = parsed;
  }

  if (type !== undefined && type !== "") {
    const norm = String(type).trim().toLowerCase();
    if (!ALLOWED_TYPES.includes(norm)) {
      return next(new AppError("type must be 'transfer' or 'purchase'.", 400));
    }
    filters.type = norm;
  }

  if (status !== undefined && status !== "") {
    const norm = String(status).trim().toLowerCase();
    if (!ALLOWED_STATUSES.includes(norm)) {
      return next(new AppError("Invalid recommendation status query parameter.", 400));
    }
    filters.status = norm;
  }

  req.validatedQuery = filters;
  return next();
};

const validateCreateRecommendation = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const type =
    typeof req.body.recommendation_type === "string"
      ? req.body.recommendation_type.trim().toLowerCase()
      : "";

  if (!ALLOWED_TYPES.includes(type)) {
    errors.push("recommendation_type must be 'transfer' or 'purchase'.");
  }

  const targetBranchId = parsePositiveInt(req.body.target_branch_id);
  if (!targetBranchId) errors.push("A valid target_branch_id is required.");

  let sourceBranchId = null;
  if (type === "transfer") {
    sourceBranchId = parsePositiveInt(req.body.source_branch_id);
    if (!sourceBranchId) {
      errors.push("source_branch_id is required for transfer recommendations.");
    } else if (targetBranchId && sourceBranchId === targetBranchId) {
      errors.push("source_branch_id and target_branch_id must be different.");
    }
  } else if (req.body.source_branch_id !== undefined && req.body.source_branch_id !== null) {
    errors.push("source_branch_id must be omitted for purchase recommendations.");
  }

  const medicineId = parsePositiveInt(req.body.medicine_id);
  if (!medicineId) errors.push("A valid medicine_id is required.");

  const recommendedQuantity = parsePositiveInt(req.body.recommended_quantity);
  if (!recommendedQuantity) errors.push("recommended_quantity must be a positive integer.");

  let reason = "";
  if (typeof req.body.reason !== "string" || req.body.reason.trim().length < 5) {
    errors.push("reason is required (at least 5 characters).");
  } else if (req.body.reason.trim().length > 1000) {
    errors.push("reason must not exceed 1000 characters.");
  } else {
    reason = req.body.reason.trim();
  }

  const sanitized = {
    recommendation_type: type,
    target_branch_id: targetBranchId,
    source_branch_id: sourceBranchId,
    medicine_id: medicineId,
    recommended_quantity: recommendedQuantity,
    reason,
  };

  if (req.body.estimated_daily_demand !== undefined) {
    const demand = parseNonNegativeNumber(req.body.estimated_daily_demand);
    if (demand === null) errors.push("estimated_daily_demand must be a non-negative number.");
    else sanitized.estimated_daily_demand = demand;
  }

  if (req.body.current_stock_snapshot !== undefined) {
    if (
      typeof req.body.current_stock_snapshot !== "number" ||
      !Number.isSafeInteger(req.body.current_stock_snapshot) ||
      req.body.current_stock_snapshot < 0
    ) {
      errors.push("current_stock_snapshot must be a non-negative integer.");
    } else {
      sanitized.current_stock_snapshot = req.body.current_stock_snapshot;
    }
  }

  if (req.body.confidence_score !== undefined && req.body.confidence_score !== null) {
    const score = Number(req.body.confidence_score);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      errors.push("confidence_score must be between 0 and 100.");
    } else {
      sanitized.confidence_score = Number(score.toFixed(2));
    }
  }

  if (req.body.validation_notes !== undefined && req.body.validation_notes !== null) {
    if (typeof req.body.validation_notes !== "string" || req.body.validation_notes.trim().length > 1000) {
      errors.push("validation_notes must be a string up to 1000 characters.");
    } else {
      sanitized.validation_notes = req.body.validation_notes.trim();
    }
  }

  if (req.body.agent_name !== undefined && req.body.agent_name !== null) {
    if (typeof req.body.agent_name !== "string" || !req.body.agent_name.trim() || req.body.agent_name.trim().length > 100) {
      errors.push("agent_name must be a non-empty string up to 100 characters.");
    } else {
      sanitized.agent_name = req.body.agent_name.trim();
    }
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateApproveRecommendation = (req, res, next) => {
  if (req.body === undefined || req.body === null) {
    req.body = {};
    return next();
  }
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sanitized = {};

  if (req.body.supplier_id !== undefined) {
    const supplierId = parsePositiveInt(req.body.supplier_id);
    if (!supplierId) errors.push("A valid supplier_id is required.");
    else sanitized.supplier_id = supplierId;
  }

  if (req.body.unit_cost !== undefined) {
    const unitCost = parseNonNegativeNumber(req.body.unit_cost);
    if (unitCost === null) errors.push("unit_cost must be a non-negative number.");
    else sanitized.unit_cost = unitCost;
  }

  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 500) {
      errors.push("notes must be a string up to 500 characters.");
    } else {
      sanitized.notes = req.body.notes.trim();
    }
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

module.exports = {
  validateGetRecommendationsQuery,
  validateCreateRecommendation,
  validateApproveRecommendation,
};
