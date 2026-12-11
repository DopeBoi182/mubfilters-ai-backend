const express = require("express");
const authMiddleware = require("../middleware/auth");
const { createExpense, listExpenses } = require("../controllers/expense.controller");

const router = express.Router();

router.use(authMiddleware);
router.post("/", createExpense);
router.get("/", listExpenses);

module.exports = router;
