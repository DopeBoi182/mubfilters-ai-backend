const express = require("express");
const authMiddleware = require("../middleware/auth");
const { getHistory, sendMessage } = require("../controllers/chat.controller");

const router = express.Router();

router.use(authMiddleware);
router.get("/history", getHistory);
router.post("/", sendMessage);

module.exports = router;
