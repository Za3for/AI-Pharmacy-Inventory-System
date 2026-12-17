const crypto = require("crypto");
const env = require("../../config/env");

const ALGO = "aes-256-gcm";
const IV_LEN = 12;

const deriveKey = () => {
  const master = (process.env.ETA_ENCRYPTION_KEY || env.jwt.secret || "").trim();
  if (!master) {
    throw new Error("Missing encryption secret material.");
  }
  return crypto.createHash("sha256").update(master, "utf8").digest();
};

const encryptSecret = (plaintext) => {
  if (plaintext === null || plaintext === undefined || String(plaintext).trim() === "") {
    return null;
  }
  const key = deriveKey();
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(String(plaintext).trim(), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
};

const decryptSecret = (ciphertext) => {
  if (!ciphertext || typeof ciphertext !== "string") return null;
  const parts = ciphertext.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  const key = deriveKey();
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const data = Buffer.from(parts[3], "base64");
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
};

module.exports = {
  encryptSecret,
  decryptSecret,
};
