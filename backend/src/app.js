const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const env = require("./config/env");
const pool = require("./config/db");
const authRoutes = require("./features/auth/auth.routes");
const userRoutes = require("./features/users/user.routes");
const branchRoutes = require("./features/branches/branch.routes");
const roleRoutes = require("./features/roles/role.routes");
const profileRoutes = require("./features/profile/profile.routes");
const productRoutes = require("./features/products/product.routes");
const supplierRoutes = require("./features/suppliers/supplier.routes");
const inventoryRoutes = require("./features/inventory/inventory.routes");
const purchaseRoutes = require("./features/purchases/purchase.routes");
const saleRoutes = require("./features/sales/sale.routes");
const shiftRoutes = require("./features/shifts/shift.routes");
const { etaRouter, deliveryRouter, insuranceRouter } = require("./features/compliance/compliance.routes");
const reportRoutes = require("./features/reports/report.routes");
const transferRoutes = require("./features/transfers/transfer.routes");
const recommendationRoutes = require("./features/recommendations/recommendation.routes");
const notificationRoutes = require("./features/notifications/notification.routes");
const chatbotRoutes = require("./features/chatbot/chatbot.routes");
const auditRoutes = require("./features/audits/audit.routes");
const monitoringRoutes = require("./features/monitoring/monitoring.routes");
const simulationRoutes = require("./features/simulation/simulation.routes");
const authenticateToken = require("./shared/middleware/auth.middleware");
const { apiLimiter } = require("./shared/middleware/rate-limit.middleware");
const { rejectCamelCaseQueryParams } = require("./shared/middleware/query-params.middleware");
const notFoundHandler = require("./shared/middleware/not-found.middleware");
const errorHandler = require("./shared/middleware/error.middleware");

const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");

// Global security & parsing middlewares
app.use(helmet());
app.use(cors({ origin: env.corsOrigin }));
app.use(express.json({ limit: "10kb" }));
app.use("/api", apiLimiter);
app.use("/api", rejectCamelCaseQueryParams);

// Feature routes
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/branches", branchRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/products", productRoutes);
app.use("/api/suppliers", supplierRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/purchases", purchaseRoutes);
app.use("/api/sales", saleRoutes);
app.use("/api/shifts", shiftRoutes);
app.use("/api/eta", etaRouter);
app.use("/api/delivery", deliveryRouter);
app.use("/api/insurance", insuranceRouter);
app.use("/api/reports", reportRoutes);
app.use("/api/transfers", transferRoutes);
app.use("/api/recommendations", recommendationRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/chatbot", chatbotRoutes);
app.use("/api/audits", auditRoutes);
app.use("/api/monitoring", monitoringRoutes);
app.use("/api/simulation", simulationRoutes);

// Protected diagnostic route (disabled in production)
if (env.nodeEnv !== "production") {
  app.get("/api/protected", authenticateToken, (req, res) => {
    res.status(200).json({
      success: true,
      message: "You accessed a protected route",
      user: req.user,
    });
  });
}

// Backend liveness check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Backend is running",
  });
});

// Database readiness / availability check
app.get("/api/health/db", async (req, res) => {
  try {
    await pool.query("SELECT 1 AS ok");
    return res.status(200).json({
      success: true,
      message: "Database connection is healthy",
      database: "connected",
    });
  } catch (error) {
    return res.status(503).json({
      success: false,
      message: "Database service is temporarily unavailable.",
      database: "unavailable",
    });
  }
});

// 404 and centralized error handling
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
