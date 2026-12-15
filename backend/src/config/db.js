const mysql = require("mysql2/promise");
const env = require("./env");

const poolLimit = Number(process.env.DB_POOL_LIMIT) || 10;

const commonPoolOptions = {
  waitForConnections: true,
  connectionLimit: poolLimit,
  maxIdle: Math.min(poolLimit, 5),
  idleTimeout: 60000,
  queueLimit: 0,
  connectTimeout: 10000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  allowPublicKeyRetrieval: true,
};

/**
 * Shared MySQL connection pool configured from validated environment variables.
 */
const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.name,
  ...commonPoolOptions,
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
      ...commonPoolOptions,
    })
  : pool;

pool.readPool = readPool;

module.exports = pool;
