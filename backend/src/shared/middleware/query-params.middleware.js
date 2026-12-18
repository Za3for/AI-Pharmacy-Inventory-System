const AppError = require("../errors/app-error");

const DISALLOWED_CAMEL_PARAMS = Object.freeze({
  branchId: "branch_id",
  medicineId: "medicine_id",
  supplierId: "supplier_id",
  categoryId: "category_id",
  fromBranchId: "from_branch_id",
  toBranchId: "to_branch_id",
});

/**
 * Rejects common camelCase query parameters (e.g., ?branchId=1) with HTTP 400
 * instead of silently ignoring them and returning unscoped data.
 */
const rejectCamelCaseQueryParams = (req, _res, next) => {
  const query = req.query;
  if (query && typeof query === "object") {
    for (const [camelKey, snakeKey] of Object.entries(DISALLOWED_CAMEL_PARAMS)) {
      if (Object.prototype.hasOwnProperty.call(query, camelKey)) {
        return next(
          new AppError(
            `Invalid query parameter '${camelKey}'. Use snake_case '${snakeKey}' instead.`,
            400,
          ),
        );
      }
    }
  }
  return next();
};

module.exports = {
  rejectCamelCaseQueryParams,
  DISALLOWED_CAMEL_PARAMS,
};
