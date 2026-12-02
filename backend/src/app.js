const express = require("express");
const cors = require("cors");

const env = require("./config/env");
const authRoutes = require("./features/auth/auth.routes");
const userRoutes = require("./features/users/user.routes");
const authenticateToken = require("./shared/middleware/auth.middleware");
const securityHeaders = require("./shared/middleware/security-headers.middleware");
const notFoundHandler = require("./shared/middleware/not-found.middleware");
const errorHandler = require("./shared/middleware/error.middleware");

const app = express();

app.disable("x-powered-by");

// Global middlewares
app.use(securityHeaders);
app.use(cors({ origin: env.corsOrigin }));
app.use(express.json({ limit: "10kb" }));

// Feature routes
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

// 404 and centralized error handling
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
