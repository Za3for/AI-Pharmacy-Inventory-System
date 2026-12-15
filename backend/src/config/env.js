const path = require("path");
const dotenv = require("dotenv");

// Resolve .env relative to backend/ so it loads regardless of process.cwd()
dotenv.config({
  path: path.resolve(__dirname, "../../.env"),
  quiet: true,
});

const requiredNonEmpty = ["DB_HOST", "DB_USER", "DB_NAME", "JWT_SECRET"];
const missingVars = requiredNonEmpty.filter(
  (key) => typeof process.env[key] !== "string" || !process.env[key].trim(),
);

if (process.env.DB_PASSWORD === undefined) {
  missingVars.push("DB_PASSWORD");
}

if (missingVars.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missingVars.join(", ")}`,
  );
}

const parsePort = (rawPort, fallback) => {
  if (rawPort === undefined || rawPort === "") {
    return fallback;
  }

  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error(`Invalid port value: ${rawPort}`);
  }

  return parsed;
};

const parseCorsOrigin = (rawOrigin, nodeEnv = process.env.NODE_ENV || "development") => {
  const trimmed = typeof rawOrigin === "string" ? rawOrigin.trim() : "";
  if (!trimmed || trimmed === "*") {
    if (nodeEnv === "production") {
      throw new Error(
        "CORS_ORIGIN must be explicitly set to an allowlisted origin in production (wildcard '*' is not allowed).",
      );
    }
    return "*";
  }
  return trimmed
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
};

const nodeEnv = process.env.NODE_ENV || "development";

const env = Object.freeze({
  nodeEnv,
  port: parsePort(process.env.PORT, 5000),
  corsOrigin: parseCorsOrigin(process.env.CORS_ORIGIN, nodeEnv),
  parseCorsOrigin,
  get aiAgentApiKey() {
    return process.env.AI_AGENT_API_KEY
      ? process.env.AI_AGENT_API_KEY.trim()
      : null;
  },
  get aiChatbotUrl() {
    return process.env.AI_CHATBOT_URL
      ? process.env.AI_CHATBOT_URL.trim()
      : null;
  },
  get aiAuditUrl() {
    if (process.env.AI_AUDIT_URL && process.env.AI_AUDIT_URL.trim()) {
      return process.env.AI_AUDIT_URL.trim();
    }
    if (process.env.AI_CHATBOT_URL && process.env.AI_CHATBOT_URL.trim()) {
      try {
        return `${new URL(process.env.AI_CHATBOT_URL.trim()).origin}/audit/run`;
      } catch {
        return null;
      }
    }
    return null;
  },
  get adminSetupSecret() {
    return process.env.ADMIN_SETUP_SECRET
      ? process.env.ADMIN_SETUP_SECRET.trim()
      : null;
  },
  db: Object.freeze({
    host: process.env.DB_HOST.trim(),
    port: parsePort(process.env.DB_PORT, 3306),
    readHost: process.env.DB_READ_HOST ? process.env.DB_READ_HOST.trim() : null,
    readPort: parsePort(process.env.DB_READ_PORT, parsePort(process.env.DB_PORT, 3306)),
    user: process.env.DB_USER.trim(),
    password: process.env.DB_PASSWORD,
    name: process.env.DB_NAME.trim(),
  }),
  jwt: Object.freeze({
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || "1h",
  }),
});

module.exports = env;
