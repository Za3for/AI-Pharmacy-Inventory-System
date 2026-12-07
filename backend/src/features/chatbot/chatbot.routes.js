const express = require("express");
const chatbotController = require("./chatbot.controller");
const { validateChatbotQuestion } = require("./chatbot.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const { aiLimiter } = require("../../shared/middleware/rate-limit.middleware");

const router = express.Router();

router.use(authenticateToken);

router.post("/ask", aiLimiter, validateChatbotQuestion, chatbotController.ask);

module.exports = router;
