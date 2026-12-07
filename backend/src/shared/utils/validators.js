const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_BCRYPT_BYTES = 72;

/**
 * Checks whether a value is a plain key-value object (not null or an array).
 * @param {unknown} value
 * @returns {boolean}
 */
const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * Parses a positive safe integer from a number or digit-only string.
 * Rejects booleans, arrays, floats, zero, and negative numbers.
 * @param {unknown} value
 * @returns {number|null}
 */
const MAX_MYSQL_INT = 2147483647;

const parsePositiveInt = (value) => {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 && value <= MAX_MYSQL_INT ? value : null;
  }

  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= MAX_MYSQL_INT ? parsed : null;
  }

  return null;
};

/**
 * Trims and lowercases an email string.
 * @param {string} email
 * @returns {string}
 */
const normalizeEmail = (email) => email.trim().toLowerCase();

/**
 * Validates basic email format and DB column length constraint.
 * @param {string} email
 * @returns {boolean}
 */
const isValidEmail = (email) =>
  typeof email === "string" &&
  email.length <= 150 &&
  EMAIL_REGEX.test(email);

/**
 * Checks whether a password fits within bcrypt's 72-byte limit.
 * @param {string} password
 * @returns {boolean}
 */
const isWithinBcryptLimit = (password) =>
  typeof password === "string" &&
  Buffer.byteLength(password, "utf8") <= MAX_BCRYPT_BYTES;

/**
 * Checks whether a password meets complexity rules:
 * >= 8 chars, <= 72 UTF-8 bytes, uppercase, lowercase, digit, and special character.
 * @param {string} password
 * @returns {boolean}
 */
const isStrongPassword = (password) =>
  typeof password === "string" &&
  password.length >= 8 &&
  isWithinBcryptLimit(password) &&
  /[A-Z]/.test(password) &&
  /[a-z]/.test(password) &&
  /[0-9]/.test(password) &&
  /[^A-Za-z0-9]/.test(password);

module.exports = {
  isPlainObject,
  parsePositiveInt,
  normalizeEmail,
  isValidEmail,
  isWithinBcryptLimit,
  isStrongPassword,
  MAX_BCRYPT_BYTES,
};
