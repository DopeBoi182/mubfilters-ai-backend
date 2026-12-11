const jwt = require("jsonwebtoken");
const User = require("../models/User");

function buildToken(user) {
  return jwt.sign(
    {
      userId: user._id,
      username: user.username,
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

async function register(req, res) {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: "username and password are required" });
    }

    const existingUser = await User.findOne({ username });
    if (existingUser) {
      return res.status(409).json({ error: "username already exists" });
    }

    const user = await User.create({ username, password });
    const token = buildToken(user);

    return res.status(201).json({
      token,
      user: { id: user._id, username: user.username },
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to register user" });
  }
}

async function login(req, res) {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: "username and password are required" });
    }

    const user = await User.findOne({ username });

    if (!user || user.password !== password) {
      return res.status(401).json({ error: "invalid credentials" });
    }

    const token = buildToken(user);

    return res.json({
      token,
      user: { id: user._id, username: user.username },
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to login" });
  }
}

async function listUsers(req, res) {
  try {
    const users = await User.find({})
      .select("_id username")
      .sort({ username: 1 })
      .lean();

    return res.json({
      users: users.map((user) => ({
        id: String(user._id),
        username: user.username,
      })),
      currentUserId: String(req.userId),
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to load users" });
  }
}

module.exports = {
  register,
  login,
  listUsers,
};
