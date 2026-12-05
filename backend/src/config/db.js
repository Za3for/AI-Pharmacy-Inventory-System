const mysql = require("mysql2/promise");
const env = require("./env");

/**
 * Shared MySQL connection pool configured from validated environment variables.
 */
const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.name,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  allowPublicKeyRetrieval: true,
});

/**
 * Optional Read Replica pool when DB_READ_HOST is configured; falls back to primary pool.
 */
const readPool = env.db.readHost
  ? mysql.createPool({
      host: env.db.readHost,
      port: env.db.readPort,
      user: env.db.user,
      password: env.db.password,
      database: env.db.name,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      allowPublicKeyRetrieval: true,
    })
  : pool;

pool.readPool = readPool;

module.exports = pool;
