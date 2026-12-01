const express = require("express");
const cors = require("cors");

const authRoutes = require("./routes/auth.routes");
const userRoutes = require("./routes/user.routes");

const authenticateToken = require("./middleware/auth.middleware");

const app = express();

// Middlewares
app.use(cors());
app.use(express.json({ limit: "10kb" }));

// Main API routes
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);

// Protected test route
app.get("/api/protected", authenticateToken, (req, res) => {
  res.status(200).json({
    success: true,
    message: "You accessed a protected route",
    user: req.user,
  });
});

// Backend health check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Backend is running",
  });
});

// Handle unknown routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

module.exports = app;
