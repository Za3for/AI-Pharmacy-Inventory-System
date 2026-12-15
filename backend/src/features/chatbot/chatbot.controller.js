const AppError = require("../../shared/errors/app-error");
const chatbotService = require("./chatbot.service");

const ask = async (req, res) => {
  const result = await chatbotService.askChatbot(req.body, req.user);
  return res.status(200).json({
    success: true,
    message: "Chatbot response generated successfully.",
    data: result,
  });
};

const askStream = async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") res.flushHeaders();

  let closed = false;
  req.on("close", () => {
    closed = true;
  });

  const writeEvent = (event, payload) => {
    if (closed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    writeEvent("status", { stage: "analyzing" });
    const result = await chatbotService.askChatbot(req.body, req.user);
    if (closed) return;

    const fullText = String(result?.answer || "");
    const tokens = fullText.match(/\S+\s*|\n+/g) || [fullText];
    const chunkSize = tokens.length > 80 ? 5 : 3;

    for (let i = 0; i < tokens.length; i += chunkSize) {
      if (closed) return;
      writeEvent("chunk", { text: tokens.slice(i, i + chunkSize).join("") });
      await new Promise((resolve) => setTimeout(resolve, 18));
    }

    writeEvent("done", {
      source: result?.source || "gemini_copilot",
      read_only: result?.read_only ?? true,
      branch_id: result?.branch_id ?? null,
      action_card: result?.action_card ?? null,
      answer: fullText,
      data: result?.data ?? null,
    });
  } catch (err) {
    const safeMsg = err instanceof AppError ? err.message : "Chatbot request failed.";
    writeEvent("error", { message: safeMsg });
  } finally {
    if (!res.writableEnded) res.end();
  }
};

const executeAction = async (req, res) => {
  const result = await chatbotService.executeChatbotAction(req.body, req.user);
  return res.status(200).json({
    success: true,
    message: "Action executed successfully.",
    data: result,
  });
};

module.exports = {
  ask,
  askStream,
  executeAction,
};
