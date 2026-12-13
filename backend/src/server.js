const env = require("./config/env");
const app = require("./app");
const pool = require("./config/db");
const ensureM5Schema = require("./db/ensureM5Schema");
const ensureM7Schema = require("./db/ensureM7Schema");
const ensureM8Schema = require("./db/ensureM8Schema");
const { startScheduler } = require("./features/monitoring/monitoring.scheduler");

let server;

const startServer = async () => {
  try {
    const connection = await pool.getConnection();
    console.log("Database connected successfully");
    await ensureM5Schema(connection);
    await ensureM7Schema(connection);
    await ensureM8Schema(connection);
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
  console.log(`${signal} received. Shutting down gracefully...`);
  if (server) {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  } else {
    await pool.end();
    process.exit(0);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

startServer();
