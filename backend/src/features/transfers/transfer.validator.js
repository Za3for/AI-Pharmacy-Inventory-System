const AppError = require("../../shared/errors/app-error");
const { isPlainObject, parsePositiveInt } = require("../../shared/utils/validators");

const ALLOWED_TRANSFER_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "in_transit",
  "completed",
  "cancelled",
];

const validateGetTransfersQuery = (req, res, next) => {
  const { branch_id, status } = req.query;
  const filters = {};

  if (branch_id !== undefined && branch_id !== "") {
    const parsed = parsePositiveInt(branch_id);
    if (!parsed) return next(new AppError("Invalid branch_id query parameter.", 400));
    filters.branchId = parsed;
  }

  if (status !== undefined && status !== "") {
    const norm = String(status).trim().toLowerCase();
    if (!ALLOWED_TRANSFER_STATUSES.includes(norm)) {
      return next(new AppError("Invalid transfer status query parameter.", 400));
    }
    filters.status = norm;
  }

  req.validatedQuery = filters;
  return next();
};

const validateCreateTransfer = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  const sourceBranchId = parsePositiveInt(req.body.source_branch_id);
  const destinationBranchId = parsePositiveInt(req.body.destination_branch_id);

  if (!sourceBranchId) errors.push("A valid source_branch_id is required.");
  if (!destinationBranchId) errors.push("A valid destination_branch_id is required.");
  if (sourceBranchId && destinationBranchId && sourceBranchId === destinationBranchId) {
    errors.push("source_branch_id and destination_branch_id must be different.");
  }

  let notes = null;
  if (req.body.notes !== undefined && req.body.notes !== null) {
    if (typeof req.body.notes !== "string" || req.body.notes.trim().length > 1000) {
      errors.push("notes must be a string up to 1000 characters.");
    } else {
      notes = req.body.notes.trim();
    }
  }

  let sanitizedItems = [];
  if (!Array.isArray(req.body.items) || req.body.items.length === 0) {
    errors.push("items must be a non-empty array.");
  } else {
    const seenBatches = new Set();
    sanitizedItems = req.body.items.map((item, idx) => {
      if (!isPlainObject(item)) {
        errors.push(`items[${idx}] must be an object.`);
        return null;
      }

      const batchId = parsePositiveInt(item.batch_id);
      const qty = parsePositiveInt(item.quantity);

      if (!batchId) errors.push(`items[${idx}].batch_id must be a positive integer.`);
      else if (seenBatches.has(batchId)) {
        errors.push(`Duplicate batch_id ${batchId} in transfer items.`);
      } else {
        seenBatches.add(batchId);
      }

      if (!qty) errors.push(`items[${idx}].quantity must be a positive integer.`);

      return { batch_id: batchId, quantity: qty };
    });
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = {
    source_branch_id: sourceBranchId,
    destination_branch_id: destinationBranchId,
    items: sanitizedItems,
    ...(notes !== null && { notes }),
  };
  return next();
};

module.exports = {
  validateGetTransfersQuery,
  validateCreateTransfer,
};
