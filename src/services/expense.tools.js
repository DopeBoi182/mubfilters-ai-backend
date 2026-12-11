const Expense = require("../models/Expense");
const mongoose = require("mongoose");
const User = require("../models/User");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const METHODS = ["cash", "credit", "transfer"];

const EXPENSE_TOOLS = [
  {
    type: "function",
    name: "get_expenses",
    description:
      "Read personal expenses from this user's collection. Use for all-time totals, date/date-range totals, yesterday/kemarin, exact date, recent activity, and totals by payment method.",
    strict: false,
    parameters: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Exact date in YYYY-MM-DD",
        },
        date_from: {
          type: "string",
          description: "Start date in YYYY-MM-DD",
        },
        date_to: {
          type: "string",
          description: "End date in YYYY-MM-DD",
        },
        method: {
          type: "string",
          enum: METHODS,
          description: "Payment method filter",
        },
        target_username: {
          type: "string",
          description:
            "Optional username to fetch expenses for another user, for example 'kaka' or 'Vaughan'.",
        },
        target_user_id: {
          type: "string",
          description: "Optional target user id if username is unavailable.",
        },
      },
      additionalProperties: false,
    },
  },
];

function pickDate(value) {
  const text = String(value || "").trim();
  return DATE_PATTERN.test(text) ? text : "";
}

function pickMethod(value) {
  const text = String(value || "").toLowerCase().trim();
  return METHODS.includes(text) ? text : "";
}

function pickUserId(value) {
  const text = String(value || "").trim();
  return mongoose.Types.ObjectId.isValid(text) ? text : "";
}

async function resolveTargetUser(args, requesterUserId) {
  const requestedUserId = pickUserId(args.target_user_id);
  const requestedUsername = String(args.target_username || "").trim();

  if (requestedUserId) {
    const user = await User.findById(requestedUserId).select("_id username").lean();
    return user ? { userId: String(user._id), username: user.username } : null;
  }

  if (requestedUsername) {
    const user = await User.findOne({
      username: { $regex: `^${requestedUsername.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
    })
      .select("_id username")
      .lean();
    return user ? { userId: String(user._id), username: user.username } : null;
  }

  const requester = await User.findById(requesterUserId).select("_id username").lean();
  return requester ? { userId: String(requester._id), username: requester.username } : null;
}

async function executeExpenseTool(name, rawArgs, userId) {
  if (name !== "get_expenses") {
    return { error: `Unknown expense tool: ${name}` };
  }

  if (!userId) {
    return { error: "User context is required" };
  }

  const user = await User.findById(userId).select("_id").lean();
  if (!user) {
    return { error: "Invalid user context" };
  }

  const args =
    rawArgs && typeof rawArgs === "object"
      ? rawArgs
      : (() => {
          try {
            return rawArgs ? JSON.parse(rawArgs) : {};
          } catch {
            return {};
          }
        })();

  const date = pickDate(args.date);
  const dateFrom = pickDate(args.date_from);
  const dateTo = pickDate(args.date_to);
  const method = pickMethod(args.method);
  const targetUser = await resolveTargetUser(args, userId);
  if (!targetUser) {
    return { error: "Target user not found" };
  }

  const query = { userId: targetUser.userId };
  // If no date filter is provided, this returns all expenses for this user.
  if (date) {
    query.spentOn = date;
  } else if (dateFrom || dateTo) {
    query.spentOn = {};
    if (dateFrom) query.spentOn.$gte = dateFrom;
    if (dateTo) query.spentOn.$lte = dateTo;
  }
  if (method) query.method = method;

  const expenses = await Expense.find(query)
    .sort({ spentOn: -1, createdAt: -1 })
    .limit(200)
    .lean();

  const totalsByMethod = { cash: 0, credit: 0, transfer: 0 };
  let totalRupiah = 0;

  for (const expense of expenses) {
    const amount = Number(expense.amount) || 0;
    totalRupiah += amount;
    if (totalsByMethod[expense.method] != null) {
      totalsByMethod[expense.method] += amount;
    }
  }

  return {
    filters: {
      date: date || null,
      date_from: date || dateFrom || null,
      date_to: date || dateTo || null,
      method: method || null,
      target_username: targetUser.username,
      target_user_id: targetUser.userId,
    },
    count: expenses.length,
    total_rupiah: totalRupiah,
    totals_by_method: totalsByMethod,
    expenses: expenses.map((expense) => ({
      id: String(expense._id),
      spentOn: expense.spentOn,
      method: expense.method,
      amount: expense.amount,
      note: expense.note || "",
      createdAt: expense.createdAt,
    })),
  };
}

module.exports = {
  EXPENSE_TOOLS,
  executeExpenseTool,
};
