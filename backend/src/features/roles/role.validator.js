const AppError = require("../../shared/errors/app-error");
const { isPlainObject } = require("../../shared/utils/validators");

const ROLE_NAME_REGEX = /^[a-z][a-z0-9_]*$/;

const validateRoleFields = (body, { isUpdate = false } = {}) => {
  const errors = [];
  const sanitized = {};

  if (!isUpdate || Object.prototype.hasOwnProperty.call(body, "role_name")) {
    if (typeof body.role_name !== "string" || !body.role_name.trim()) {
      errors.push("role_name is required.");
    } else {
      const normalized = body.role_name.trim().toLowerCase();
      if (
        normalized.length < 2 ||
        normalized.length > 50 ||
        !ROLE_NAME_REGEX.test(normalized)
      ) {
        errors.push(
          "role_name must be 2-50 lowercase letters, digits, or underscores starting with a letter.",
        );
      } else {
        sanitized.role_name = normalized;
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "description")) {
    if (body.description === null || body.description === "") {
      sanitized.description = null;
    } else if (typeof body.description !== "string") {
      errors.push("description must be a string.");
    } else if (body.description.trim().length > 255) {
      errors.push("description must not exceed 255 characters.");
    } else {
      sanitized.description = body.description.trim();
    }
  }

  return { errors, sanitized };
};

const validateCreateRole = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["Request body must be a JSON object."]),
    );
  }

  const { errors, sanitized } = validateRoleFields(req.body, { isUpdate: false });
  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

const validateUpdateRole = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(
      new AppError("Validation failed", 400, ["Request body must be a JSON object."]),
    );
  }

  const { errors, sanitized } = validateRoleFields(req.body, { isUpdate: true });
  if (Object.keys(sanitized).length === 0 && errors.length === 0) {
    errors.push("At least one updatable role field is required.");
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = sanitized;
  return next();
};

module.exports = {
  validateCreateRole,
  validateUpdateRole,
};
