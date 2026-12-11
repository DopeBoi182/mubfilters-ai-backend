const ChatMessage = require("../models/ChatMessage");
const { generateAssistantReply } = require("../services/ai.service");

async function getHistory(req, res) {
  try {
    const messages = await ChatMessage.find({ userId: req.userId }).sort({ createdAt: 1 });
    return res.json({ messages });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to load history" });
  }
}

async function sendMessage(req, res) {
  try {
    const { message, language } = req.body;
    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "message is required" });
    }

    const preferredLanguage = language === "en" ? "en" : "id";

    const previousMessages = await ChatMessage.find({ userId: req.userId })
      .sort({ createdAt: 1 })
      .lean();

    const assistantReply = await generateAssistantReply(
      previousMessages,
      message.trim(),
      preferredLanguage,
      req.userId
    );

    const savedUserMessage = await ChatMessage.create({
      userId: req.userId,
      role: "user",
      content: message.trim(),
    });

    const savedAssistantMessage = await ChatMessage.create({
      userId: req.userId,
      role: "assistant",
      content: assistantReply,
    });

    return res.status(201).json({
      messages: [savedUserMessage, savedAssistantMessage],
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to send message" });
  }
}

async function clearHistory(req, res) {
  try {
    await ChatMessage.deleteMany({ userId: req.userId });
    return res.json({ ok: true });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to clear history" });
  }
}

module.exports = {
  getHistory,
  sendMessage,
  clearHistory,
};
