const env = require("./config/env");
const app = require("./app");
const pool = require("./config/db");
const ensureM5Schema = require("./db/ensureM5Schema");
const ensureM7Schema = require("./db/ensureM7Schema");
const ensureM8Schema = require("./db/ensureM8Schema");
const ensureM9Schema = require("./db/ensureM9Schema");
const ensureM10Schema = require("./db/ensureM10Schema");
const ensureM11Schema = require("./db/ensureM11Schema");
const ensureM12Schema = require("./db/ensureM12Schema");
const ensureM13Schema = require("./db/ensureM13Schema");
const { startScheduler, stopScheduler } = require("./features/monitoring/monitoring.scheduler");

let server;
let isShuttingDown = false;

const startServer = async () => {
  try {
    const connection = await pool.getConnection();
    console.log("Database connected successfully");
    await ensureM5Schema(connection);
    await ensureM7Schema(connection);
    await ensureM8Schema(connection);
    await ensureM9Schema(connection);
    await ensureM10Schema(connection);
    await ensureM11Schema(connection);
    await ensureM12Schema(connection);
    await ensureM13Schema(connection);
    connection.release();

    server = app.listen(env.port, () => {
      console.log(`Server running on port ${env.port}`);
      startScheduler().catch((err) => console.error("Scheduler init failed:", err.message));
    });
  } catch (error) {
    console.error("Database connection failed:", error.message);
    process.exit(1);
  }
};

const shutdown = async (signal) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`${signal} received. Shutting down gracefully...`);
  stopScheduler();

  const forceTimer = setTimeout(() => {
    console.error("Graceful shutdown timed out after 10s; forcing exit.");
    process.exit(1);
  }, 10000);
  if (typeof forceTimer.unref === "function") forceTimer.unref();

  try {
    if (server) {
      if (typeof server.closeIdleConnections === "function") {
        server.closeIdleConnections();
      }
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
    process.exit(0);
  } catch (err) {
    console.error("Error during graceful shutdown:", err?.message || err);
    process.exit(1);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  console.error("[process] Unhandled Promise Rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[process] Uncaught Exception:", err);
  shutdown("uncaughtException");
});

startServer();
