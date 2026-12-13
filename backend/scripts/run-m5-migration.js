const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

async function runMigration() {
  const dbHost = process.env.MIGRATION_DB_HOST || process.env.DB_HOST || "localhost";
  const dbPort = Number(process.env.MIGRATION_DB_PORT || process.env.DB_PORT || 3306);
  const dbUser = process.env.MIGRATION_DB_USER || process.env.DB_USER;
  const dbPassword = process.env.MIGRATION_DB_PASSWORD ?? process.env.DB_PASSWORD;
  const dbName = process.env.MIGRATION_DB_NAME || process.env.DB_NAME || "pharmacy_inventory";

  const sqlPath = path.join(
    __dirname,
    "..",
    "..",
    "database",
    "migrations",
    "006_m5_scrap_cycle_count_supplier_returns.sql",
  );
  const rawSql = fs.readFileSync(sqlPath, "utf8");
  const statements = rawSql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);

  console.log(`Applying Migration 006 as '${dbUser}'@${dbHost}:${dbPort}/${dbName} (${statements.length} statements)...`);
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
    for (let i = 0; i < statements.length; i += 1) {
      const stmt = statements[i];
      const preview = stmt.split("\n")[0].slice(0, 80);
      await conn.query(stmt);
      console.log(`  [${i + 1}/${statements.length}] OK: ${preview}`);
    }

    const [tables] = await conn.query(
      `SHOW TABLES WHERE \`Tables_in_${dbName}\` IN ('inventory_scraps', 'cycle_counts', 'cycle_count_items', 'supplier_returns', 'supplier_return_items')`,
    );
    console.log(`Verified ${tables.length}/5 new M5 tables exist.`);
    const [enumCol] = await conn.query(
      `SHOW COLUMNS FROM stock_movements LIKE 'movement_type'`,
    );
    console.log(`stock_movements.movement_type => ${enumCol[0]?.Type}`);
  } finally {
    await conn.end();
  }
}

runMigration().catch((err) => {
  console.error("Migration 006 failed:", err.message);
  process.exit(1);
});
