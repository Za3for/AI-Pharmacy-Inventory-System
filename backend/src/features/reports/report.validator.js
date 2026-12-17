const AppError = require("../../shared/errors/app-error");
const { parsePositiveInt } = require("../../shared/utils/validators");

const parseBranchParam = (raw) => {
  if (raw === undefined || raw === "") return null;
  const parsed = parsePositiveInt(raw);
  if (!parsed) throw new AppError("Invalid branch_id query parameter.", 400);
  return parsed;
};

const validateBranchOnlyQuery = (req, res, next) => {
  try {
    req.validatedQuery = { branchId: parseBranchParam(req.query.branch_id) };
    return next();
  } catch (err) {
    return next(err);
  }
};

const validateSurplusQuery = (req, res, next) => {
  try {
    const branchId = parseBranchParam(req.query.branch_id);
    let multiplier;
    let minExcess = 1;

    if (req.query.multiplier !== undefined && req.query.multiplier !== "") {
      const m = Number(req.query.multiplier);
      if (!Number.isFinite(m) || m < 1 || m > 100) {
        return next(new AppError("multiplier must be between 1 and 100.", 400));
      }
      multiplier = m;
    }

    if (req.query.min_excess !== undefined && req.query.min_excess !== "") {
      const e = parsePositiveInt(req.query.min_excess);
      if (!e) return next(new AppError("min_excess must be a positive integer.", 400));
      minExcess = e;
    }

    let page = 1;
    let limit = 50;
    if (req.query.page !== undefined && req.query.page !== "") {
      const p = parsePositiveInt(req.query.page);
      if (!p || p > 10000) return next(new AppError("Invalid page query parameter.", 400));
      page = p;
    }
    if (req.query.limit !== undefined && req.query.limit !== "") {
      const l = parsePositiveInt(req.query.limit);
      if (!l || l > 500) return next(new AppError("limit must be between 1 and 500.", 400));
      limit = l;
    }

    req.validatedQuery = { branchId, multiplier, minExcess, page, limit, offset: (page - 1) * limit };
    return next();
  } catch (err) {
    return next(err);
  }
};

const validateExpiringQuery = (req, res, next) => {
  try {
    const branchId = parseBranchParam(req.query.branch_id);
    let days;
    let includeExpired = true;

    if (req.query.days !== undefined && req.query.days !== "") {
      const d = parsePositiveInt(req.query.days);
      if (!d || d > 3650) {
        return next(new AppError("days must be between 1 and 3650.", 400));
      }
      days = d;
    }

    if (req.query.include_expired !== undefined && req.query.include_expired !== "") {
      const norm = String(req.query.include_expired).trim().toLowerCase();
      if (norm === "false" || norm === "0") includeExpired = false;
      else if (norm === "true" || norm === "1") includeExpired = true;
      else return next(new AppError("Invalid include_expired query parameter.", 400));
    }

    req.validatedQuery = { branchId, days, includeExpired };
    return next();
  } catch (err) {
    return next(err);
  }
};

const validateSalesSummaryQuery = (req, res, next) => {
  try {
    const branchId = parseBranchParam(req.query.branch_id);
    let days = 30;

    if (req.query.days !== undefined && req.query.days !== "") {
      const d = parsePositiveInt(req.query.days);
      if (!d || d > 3650) {
        return next(new AppError("days must be between 1 and 3650.", 400));
      }
      days = d;
    }

    req.validatedQuery = { branchId, days };
    return next();
  } catch (err) {
    return next(err);
  }
};

const validateAuditLogsQuery = (req, res, next) => {
  const { action, entity_type, limit } = req.query;
  const filters = { limit: 100 };

  if (typeof action === "string" && action.trim()) {
    filters.action = action.trim().toUpperCase();
  }
  if (typeof entity_type === "string" && entity_type.trim()) {
    filters.entityType = entity_type.trim().toLowerCase();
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

const validateAiRoiQuery = (req, res, next) => {
  try {
    const branchId = parseBranchParam(req.query.branch_id);
    let days = 30;
    let aiOnly = false;

    if (req.query.days !== undefined && req.query.days !== "") {
      const d = parsePositiveInt(req.query.days);
      if (!d || d > 3650) {
        return next(new AppError("days must be between 1 and 3650.", 400));
      }
      days = d;
    }

    if (req.query.ai_only !== undefined && req.query.ai_only !== "") {
      const norm = String(req.query.ai_only).trim().toLowerCase();
      if (norm === "true" || norm === "1") aiOnly = true;
      else if (norm === "false" || norm === "0") aiOnly = false;
      else return next(new AppError("Invalid ai_only query parameter.", 400));
    }

    req.validatedQuery = { branchId, days, aiOnly };
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  validateBranchOnlyQuery,
  validateSurplusQuery,
  validateExpiringQuery,
  validateSalesSummaryQuery,
  validateAuditLogsQuery,
  validateAiRoiQuery,
};
