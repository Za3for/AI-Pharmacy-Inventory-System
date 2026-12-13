const chatbotService = require("./chatbot.service");

const ask = async (req, res) => {
  const result = await chatbotService.askChatbot(req.body, req.user);
  return res.status(200).json({
    success: true,
    message: "Chatbot response generated successfully.",
    data: result,
  });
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
  executeAction,
};
