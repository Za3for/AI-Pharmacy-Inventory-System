const express = require("express");
const chatbotController = require("./chatbot.controller");
const { validateChatbotQuestion, validateExecuteAction } = require("./chatbot.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const { aiLimiter } = require("../../shared/middleware/rate-limit.middleware");

const router = express.Router();

router.use(authenticateToken);

router.post("/ask", aiLimiter, validateChatbotQuestion, chatbotController.ask);
router.post("/ask-stream", aiLimiter, validateChatbotQuestion, chatbotController.askStream);
router.post(
  "/execute-action",
  authorizeRoles("admin", "manager"),
  validateExecuteAction,
  chatbotController.executeAction,
);

module.exports = router;
