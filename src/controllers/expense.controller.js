const Expense = require("../models/Expense");
const mongoose = require("mongoose");
const User = require("../models/User");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const METHODS = new Set(["cash", "credit", "transfer"]);

function getJakartaDateString() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}

function sanitizeDate(value) {
  const text = String(value || "").trim();
  return DATE_PATTERN.test(text) ? text : "";
}

async function hasValidUser(userId) {
  if (!userId) return false;
  if (!mongoose.Types.ObjectId.isValid(String(userId))) return false;
  const user = await User.findById(userId).select("_id").lean();
  return Boolean(user);
}

function sanitizeUserId(value) {
  const text = String(value || "").trim();
  return mongoose.Types.ObjectId.isValid(text) ? text : "";
}

async function createExpense(req, res) {
  try {
    const validUser = await hasValidUser(req.userId);
    if (!validUser) {
      return res.status(401).json({ error: "Invalid user session" });
    }

    const method = String(req.body?.method || "").toLowerCase().trim();
    const amount = Number(req.body?.amount);
    const note = String(req.body?.note || "").trim();
    const spentOn = sanitizeDate(req.body?.spentOn) || getJakartaDateString();
    const requestedUserId = sanitizeUserId(req.body?.expenseUserId);
    const expenseUserId = requestedUserId || String(req.userId);

    if (!METHODS.has(method)) {
      return res.status(400).json({ error: "method must be cash, credit, or transfer" });
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: "amount must be a number greater than 0" });
    }

    const validExpenseUser = await hasValidUser(expenseUserId);
    if (!validExpenseUser) {
      return res.status(400).json({ error: "expense user is invalid" });
    }

    const expense = await Expense.create({
      userId: expenseUserId,
      method,
      amount: Math.round(amount),
      spentOn,
      note,
    });

    return res.status(201).json({ expense });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to create expense" });
  }
}

async function listExpenses(req, res) {
  try {
    const validUser = await hasValidUser(req.userId);
    if (!validUser) {
      return res.status(401).json({ error: "Invalid user session" });
    }

    const from = sanitizeDate(req.query?.from);
    const to = sanitizeDate(req.query?.to);
    const method = String(req.query?.method || "").toLowerCase().trim();
    const requestedUserId = sanitizeUserId(req.query?.userId);
    const expenseUserId = requestedUserId || String(req.userId);

    const validExpenseUser = await hasValidUser(expenseUserId);
    if (!validExpenseUser) {
      return res.status(400).json({ error: "expense user is invalid" });
    }

    const query = { userId: expenseUserId };

    if (from || to) {
      query.spentOn = {};
      if (from) query.spentOn.$gte = from;
      if (to) query.spentOn.$lte = to;
    }

    if (method) {
      if (!METHODS.has(method)) {
        return res.status(400).json({ error: "method must be cash, credit, or transfer" });
      }
      query.method = method;
    }

    const expenses = await Expense.find(query).sort({ spentOn: -1, createdAt: -1 });
    return res.json({ expenses });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to load expenses" });
  }
}

module.exports = {
  createExpense,
  listExpenses,
};
