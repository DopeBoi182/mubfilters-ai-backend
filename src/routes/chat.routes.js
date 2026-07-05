const express = require("express");
const authMiddleware = require("../middleware/auth");
const { getHistory, sendMessage, clearHistory } = require("../controllers/chat.controller");

const router = express.Router();

router.use(authMiddleware);
router.get("/history", getHistory);
router.delete("/history", clearHistory);
router.post("/", sendMessage);

module.exports = router;
