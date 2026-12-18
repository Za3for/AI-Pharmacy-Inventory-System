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
  const rawBranchId = req.body.branch_id ?? req.body.branchId;
  if (rawBranchId !== undefined && rawBranchId !== null && rawBranchId !== "") {
    branchId = parsePositiveInt(rawBranchId);
    if (!branchId) errors.push("A valid branch_id is required.");
  }

  let history = [];
  if (req.body.history !== undefined) {
    if (!Array.isArray(req.body.history)) {
      errors.push("history must be an array of messages.");
    } else {
      history = req.body.history
        .slice(-10)
        .filter((item) => isPlainObject(item) && typeof item.text === "string" && item.text.trim().length > 0)
        .map((item) => ({
          sender: ["bot", "assistant", "model"].includes(String(item.sender || "").toLowerCase()) ? "bot" : "user",
          text: item.text.trim().slice(0, 2000),
        }));
    }
  }

  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }

  req.body = {
    question,
    ...(branchId && { branch_id: branchId }),
    history,
  };
  return next();
};

const validateExecuteAction = (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return next(new AppError("Validation failed", 400, ["Request body must be a JSON object."]));
  }
  const { action_type, payload } = req.body;
  const errors = [];
  if (!["create_purchase_order", "create_transfer", "decide_recommendation"].includes(action_type)) {
    errors.push("action_type must be 'create_purchase_order', 'create_transfer', or 'decide_recommendation'.");
  }
  if (!isPlainObject(payload)) {
    errors.push("payload must be a JSON object.");
  } else if (action_type === "create_purchase_order") {
    if (!parsePositiveInt(payload.branch_id)) errors.push("payload.branch_id must be a positive integer.");
    if (!parsePositiveInt(payload.medicine_id)) errors.push("payload.medicine_id must be a positive integer.");
    if (!parsePositiveInt(payload.quantity)) errors.push("payload.quantity must be a positive integer.");
  } else if (action_type === "create_transfer") {
    const srcId = parsePositiveInt(payload.source_branch_id);
    const dstId = parsePositiveInt(payload.destination_branch_id);
    if (!srcId) errors.push("payload.source_branch_id must be a positive integer.");
    if (!dstId) errors.push("payload.destination_branch_id must be a positive integer.");
    if (srcId && dstId && srcId === dstId) {
      errors.push("payload.source_branch_id and payload.destination_branch_id must be different.");
    }
    if (!Array.isArray(payload.items) || payload.items.length === 0) {
      errors.push("payload.items must be a non-empty array of { batch_id, quantity }.");
    } else {
      for (const item of payload.items) {
        if (!isPlainObject(item) || !parsePositiveInt(item.batch_id) || !parsePositiveInt(item.quantity)) {
          errors.push("Each item in payload.items must have positive integer batch_id and quantity.");
          break;
        }
      }
    }
  } else if (action_type === "decide_recommendation") {
    if (!parsePositiveInt(payload.recommendation_id)) errors.push("payload.recommendation_id must be a positive integer.");
    if (!["approve", "reject"].includes(payload.decision)) {
      errors.push("payload.decision must be 'approve' or 'reject'.");
    }
  }
  if (errors.length > 0) {
    return next(new AppError("Validation failed", 400, errors));
  }
  return next();
};

module.exports = {
  validateChatbotQuestion,
  validateExecuteAction,
};
