const path = require("path");
const mysql = require("mysql2/promise");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const ensureM7Schema = require("../src/db/ensureM7Schema");

async function runMigration() {
  const dbHost = process.env.MIGRATION_DB_HOST || process.env.DB_HOST || "localhost";
  const dbPort = Number(process.env.MIGRATION_DB_PORT || process.env.DB_PORT || 3306);
  const dbUser = process.env.MIGRATION_DB_USER || process.env.DB_USER;
  const dbPassword = process.env.MIGRATION_DB_PASSWORD ?? process.env.DB_PASSWORD;
  const dbName = process.env.MIGRATION_DB_NAME || process.env.DB_NAME || "pharmacy_inventory";

  console.log(`Applying Migration 007 as '${dbUser}'@${dbHost}:${dbPort}/${dbName}...`);
  const conn = await mysql.createConnection({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: dbName,
    ...(dbHost === "localhost" || dbHost === "127.0.0.1"
      ? { ssl: { rejectUnauthorized: false } }
      : {}),
  });

  try {
    const res = await ensureM7Schema(conn);
    console.log("Result:", res);
    if (res.status === "warning") {
      throw new Error(res.error);
    }

    const [tables] = await conn.query(
      `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('branch_orderpoints', 'medicine_uoms')`,
    );
    const [medCols] = await conn.query(`SHOW COLUMNS FROM medicines LIKE 'removal_days_before_expiry'`);
    const [batchCols] = await conn.query(`SHOW COLUMNS FROM batches LIKE 'removal_date'`);
    console.log(`Verified ${tables.length}/2 tables, medicines.removal_days_before_expiry=${medCols.length}, batches.removal_date=${batchCols.length}`);
  } finally {
    await conn.end();
  }
}

runMigration().catch((err) => {
  console.error("Migration 007 failed:", err.message);
  process.exit(1);
});
