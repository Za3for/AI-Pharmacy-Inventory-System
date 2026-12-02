const AppError = require("../errors/app-error");
const { parsePositiveInt } = require("../utils/validators");

/**
 * Validates a positive integer route parameter (defaulting to :id) and stores parsed integer on req.params[paramName].
 * @param {string} [paramName="id"]
 */
const validateIdParam = (paramName = "id") => {
  return (req, res, next) => {
    const parsed = parsePositiveInt(req.params[paramName]);
    if (!parsed) {
      return next(new AppError(`Invalid ${paramName} parameter.`, 400));
    }
    req.params[paramName] = parsed;
    return next();
  };
};

module.exports = validateIdParam;
