const AppError = require("../../shared/errors/app-error");
const { isPlainObject, parsePositiveInt } = require("../../shared/utils/validators");

const validateChatbotQuestion = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }

  const errors = [];
  let question = "";

  if (typeof req.body.question !== "string" || req.body.question.trim().length < 2) {
    errors.push("question must be at least 2 characters.");
  } else if (req.body.question.trim().length > 500) {
    errors.push("question must not exceed 500 characters.");
  } else {
    question = req.body.question.trim();
  }

  let branchId = null;
  if (req.body.branch_id !== undefined && req.body.branch_id !== null) {
    branchId = parsePositiveInt(req.body.branch_id);
    if (!branchId) errors.push("A valid branch_id is required.");
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = {
    question,
    ...(branchId && { branch_id: branchId }),
  };
  return next();
};

module.exports = {
  validateChatbotQuestion,
};
