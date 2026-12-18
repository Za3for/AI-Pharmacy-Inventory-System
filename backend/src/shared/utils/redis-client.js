const net = require("net");
const tls = require("tls");
const crypto = require("crypto");
const { MemoryStore } = require("express-rate-limit");

const INSTANCE_ID = `node-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;

const parseRedisUrl = (rawUrl = process.env.REDIS_URL) => {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const useTls = u.protocol === "rediss:";
    const host = u.hostname || "127.0.0.1";
    const port = Number(u.port || (useTls ? 6380 : 6379));
    const password = u.password ? decodeURIComponent(u.password) : null;
    const username = u.username ? decodeURIComponent(u.username) : null;
    const dbMatch = /^\/(\d+)$/.exec(u.pathname || "");
    const db = dbMatch ? Number(dbMatch[1]) : 0;
    return { useTls, host, port, username, password, db };
  } catch {
    return null;
  }
};

const isConfigured = () => Boolean(parseRedisUrl());

const encodeResp = (args) => {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const str = String(arg);
    const byteLen = Buffer.byteLength(str, "utf8");
    out += `$${byteLen}\r\n${str}\r\n`;
  }
  return out;
};

const parseRespReply = (buf) => {
  const text = buf.toString("utf8");
  const nl = text.indexOf("\r\n");
  if (nl === -1) return { incomplete: true };
  const prefix = text[0];
  const line = text.slice(1, nl);
  if (prefix === "+") return { value: line, rest: buf.subarray(nl + 2) };
  if (prefix === "-") return { error: new Error(line), rest: buf.subarray(nl + 2) };
  if (prefix === ":") return { value: Number(line), rest: buf.subarray(nl + 2) };
  if (prefix === "$") {
    const len = Number(line);
    if (len === -1) return { value: null, rest: buf.subarray(nl + 2) };
    const start = nl + 2;
    const end = start + len;
    if (buf.length < end + 2) return { incomplete: true };
    return { value: buf.subarray(start, end).toString("utf8"), rest: buf.subarray(end + 2) };
  }
  return { value: line, rest: buf.subarray(nl + 2) };
};

/**
 * Sends a single pipelined sequence of RESP commands over a short-lived socket
 * with strict 2.5s timeout so a slow/unreachable Redis never hangs API requests.
 */
const execPipeline = (commands, rawUrl = process.env.REDIS_URL) =>
  new Promise((resolve, reject) => {
    const cfg = parseRedisUrl(rawUrl);
    if (!cfg) return reject(new Error("REDIS_URL is not configured"));

    const prelude = [];
    if (cfg.password) {
      prelude.push(cfg.username ? ["AUTH", cfg.username, cfg.password] : ["AUTH", cfg.password]);
    }
    if (cfg.db > 0) {
      prelude.push(["SELECT", String(cfg.db)]);
    }
    const allCmds = [...prelude, ...commands];
    const payload = allCmds.map(encodeResp).join("");

    const sock = cfg.useTls
      ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host })
      : net.connect({ host: cfg.host, port: cfg.port });

    let settled = false;
    const finish = (err, results) => {
      if (settled) return;
      settled = true;
      try {
        sock.destroy();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(results);
    };

    sock.setTimeout(2500, () => finish(new Error("Redis command timeout")));
    sock.on("error", (err) => finish(err));

    let buffer = Buffer.alloc(0);
    const replies = [];

    sock.on("connect", () => {
      sock.write(payload);
    });

    sock.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (replies.length < allCmds.length) {
        const parsed = parseRespReply(buffer);
        if (parsed.incomplete) break;
        if (parsed.error) {
          return finish(parsed.error);
        }
        replies.push(parsed.value);
        buffer = parsed.rest;
      }
      if (replies.length >= allCmds.length) {
        finish(null, replies.slice(prelude.length));
      }
    });
  });

const sendCommand = async (...args) => {
  const [reply] = await execPipeline([args]);
  return reply;
};

const incrWithExpiry = async (key, ttlSeconds) => {
  const ttl = Math.max(1, Math.ceil(Number(ttlSeconds || 60)));
  const [count] = await execPipeline([
    ["INCR", key],
    ["EXPIRE", key, String(ttl), "NX"],
  ]);
  return Number(count || 1);
};

const get = async (key) => sendCommand("GET", key);
const del = async (key) => sendCommand("DEL", key);

/**
 * Distributed lock for scheduled background jobs across multiple Backend replicas.
 * Uses `SET key ownerId NX EX ttlSeconds`.
 */
const acquireLock = async (lockKey, ttlSeconds = 300, ownerId = INSTANCE_ID) => {
  if (!isConfigured()) return true; // single-instance mode
  try {
    const reply = await sendCommand("SET", lockKey, ownerId, "NX", "EX", String(Math.max(10, ttlSeconds)));
    return reply === "OK";
  } catch (err) {
    console.warn("[redis] acquireLock failed, allowing local execution:", err?.message || err);
    return true;
  }
};

const releaseLock = async (lockKey, ownerId = INSTANCE_ID) => {
  if (!isConfigured()) return;
  try {
    const current = await get(lockKey);
    if (current === ownerId) {
      await del(lockKey);
    }
  } catch {
    // lock will auto-expire by TTL
  }
};

/**
 * express-rate-limit compatible store backed by Redis when REDIS_URL is set,
 * automatically falling back to MemoryStore when Redis is unconfigured or offline.
 */
const createRateLimitStore = ({ prefix = "rl", windowMs = 60000 } = {}) => {
  const fallback = new MemoryStore();
  fallback.init({ windowMs });
  const ttlSec = Math.max(1, Math.ceil(windowMs / 1000));

  return {
    init(options) {
      fallback.init(options);
    },
    async increment(key) {
      if (!isConfigured()) return fallback.increment(key);
      try {
        const redisKey = `autonomix:${prefix}:${key}`;
        const [totalHits, pttl] = await execPipeline([
          ["INCR", redisKey],
          ["PTTL", redisKey],
        ]);
        let remainingMs = Number(pttl);
        if (remainingMs < 0) {
          await sendCommand("EXPIRE", redisKey, String(ttlSec));
          remainingMs = windowMs;
        }
        return {
          totalHits: Number(totalHits || 1),
          resetTime: new Date(Date.now() + remainingMs),
        };
      } catch {
        return fallback.increment(key);
      }
    },
    async decrement(key) {
      if (!isConfigured()) return fallback.decrement(key);
      try {
        await sendCommand("DECR", `autonomix:${prefix}:${key}`);
      } catch {
        return fallback.decrement(key);
      }
    },
    async resetKey(key) {
      if (!isConfigured()) return fallback.resetKey(key);
      try {
        await del(`autonomix:${prefix}:${key}`);
      } catch {
        return fallback.resetKey(key);
      }
    },
    resetAll() {
      return fallback.resetAll();
    },
    shutdown() {
      return fallback.shutdown();
    },
  };
};

module.exports = {
  INSTANCE_ID,
  parseRedisUrl,
  isConfigured,
  encodeResp,
  parseRespReply,
  execPipeline,
  sendCommand,
  incrWithExpiry,
  get,
  del,
  acquireLock,
  releaseLock,
  createRateLimitStore,
};
