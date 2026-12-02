const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  isPlainObject,
  parsePositiveInt,
  normalizeEmail,
  isValidEmail,
  isWithinBcryptLimit,
  isStrongPassword,
} = require("../../src/shared/utils/validators");
const { validateLogin } = require("../../src/features/auth/auth.validator");
const {
  validateCreateUser,
  validateGetUsersQuery,
} = require("../../src/features/users/user.validator");
const AppError = require("../../src/shared/errors/app-error");

const runMiddleware = (middleware, req) =>
  new Promise((resolve) => {
    middleware(req, {}, (err) => resolve(err || null));
  });

describe("Shared Validator Utilities", () => {
  it("isPlainObject accepts plain objects and rejects primitives, arrays, and null", () => {
    assert.equal(isPlainObject({ a: 1 }), true);
    assert.equal(isPlainObject({}), true);
    assert.equal(isPlainObject(null), false);
    assert.equal(isPlainObject([]), false);
    assert.equal(isPlainObject("str"), false);
    assert.equal(isPlainObject(123), false);
  });

  it("parsePositiveInt accepts positive integers and rejects booleans, floats, zero, negatives, and arrays", () => {
    assert.equal(parsePositiveInt(1), 1);
    assert.equal(parsePositiveInt("42"), 42);
    assert.equal(parsePositiveInt(" 7 "), 7);

    assert.equal(parsePositiveInt(0), null);
    assert.equal(parsePositiveInt(-3), null);
    assert.equal(parsePositiveInt(1.5), null);
    assert.equal(parsePositiveInt(true), null);
    assert.equal(parsePositiveInt(false), null);
    assert.equal(parsePositiveInt([1]), null);
    assert.equal(parsePositiveInt("1abc"), null);
    assert.equal(parsePositiveInt(""), null);
    assert.equal(parsePositiveInt(null), null);
  });

  it("normalizeEmail, isValidEmail, and isWithinBcryptLimit work as expected", () => {
    assert.equal(normalizeEmail("  User@Example.COM "), "user@example.com");
    assert.equal(isValidEmail("user@example.com"), true);
    assert.equal(isValidEmail("invalid-email"), false);
    assert.equal(isValidEmail(`${"a".repeat(145)}@b.com`), false);

    assert.equal(isWithinBcryptLimit("a".repeat(72)), true);
    assert.equal(isWithinBcryptLimit("a".repeat(73)), false);
    assert.equal(isWithinBcryptLimit("€".repeat(25)), false); // 75 UTF-8 bytes

    assert.equal(isStrongPassword("StrongPass1!"), true);
    assert.equal(isStrongPassword("weakpass1!"), false); // no uppercase
    assert.equal(isStrongPassword("WEAKPASS1!"), false); // no lowercase
    assert.equal(isStrongPassword("WeakPass!!"), false); // no digit
    assert.equal(isStrongPassword("WeakPass12"), false); // no special char
    assert.equal(isStrongPassword("Aa1!"), false); // too short
  });
});

describe("Auth Validator Middleware", () => {
  it("normalizes email and passes valid credentials", async () => {
    const req = {
      body: { email: "  Admin@Pharmacy.LOCAL ", password: "Password123!" },
    };
    const err = await runMiddleware(validateLogin, req);
    assert.equal(err, null);
    assert.equal(req.body.email, "admin@pharmacy.local");
  });

  it("rejects missing body, invalid email, and overly long password", async () => {
    const missingErr = await runMiddleware(validateLogin, { body: {} });
    assert.ok(missingErr instanceof AppError);
    assert.equal(missingErr.statusCode, 400);

    const badEmailErr = await runMiddleware(validateLogin, {
      body: { email: "not-an-email", password: "secret" },
    });
    assert.equal(badEmailErr.statusCode, 400);
    assert.equal(badEmailErr.message, "Invalid email format");

    const longPassErr = await runMiddleware(validateLogin, {
      body: { email: "a@b.com", password: "x".repeat(73) },
    });
    assert.equal(longPassErr.statusCode, 400);
    assert.equal(longPassErr.message, "Password exceeds maximum allowed length");
  });
});

describe("User Validator Middlewares", () => {
  it("validateCreateUser sanitizes valid payloads", async () => {
    const req = {
      body: {
        branch_id: "1",
        role_id: 3,
        full_name: "  Jane Doe  ",
        email: "  JANE@Example.com ",
        password: "StrongPassword1!",
      },
    };
    const err = await runMiddleware(validateCreateUser, req);
    assert.equal(err, null);
    assert.deepEqual(req.body, {
      branch_id: 1,
      role_id: 3,
      full_name: "Jane Doe",
      email: "jane@example.com",
      password: "StrongPassword1!",
    });
  });

  it("validateCreateUser rejects boolean IDs, short passwords, and long names", async () => {
    const req = {
      body: {
        branch_id: true,
        role_id: 0,
        full_name: "a".repeat(151),
        email: "bad",
        password: "123",
      },
    };
    const err = await runMiddleware(validateCreateUser, req);
    assert.ok(err instanceof AppError);
    assert.equal(err.statusCode, 400);
    assert.equal(err.details.length, 5);
  });

  it("validateGetUsersQuery validates optional status filter", async () => {
    const emptyReq = { query: {} };
    assert.equal(await runMiddleware(validateGetUsersQuery, emptyReq), null);
    assert.equal(emptyReq.validatedStatus, null);

    const validReq = { query: { status: " PENDING " } };
    assert.equal(await runMiddleware(validateGetUsersQuery, validReq), null);
    assert.equal(validReq.validatedStatus, "pending");

    const arrayReq = { query: { status: ["pending", "active"] } };
    const arrayErr = await runMiddleware(validateGetUsersQuery, arrayReq);
    assert.equal(arrayErr.statusCode, 400);

    const badReq = { query: { status: "deleted" } };
    const badErr = await runMiddleware(validateGetUsersQuery, badReq);
    assert.equal(badErr.statusCode, 400);
  });
});
