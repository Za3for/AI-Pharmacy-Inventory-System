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
const {
  validateLogin,
  validateChangePassword,
  validateForgotPassword,
  validateResetPassword,
} = require("../../src/features/auth/auth.validator");
const {
  validateCreateUser,
  validateGetUsersQuery,
} = require("../../src/features/users/user.validator");
const {
  validateCreateBranch,
  validateUpdateBranchStatus,
} = require("../../src/features/branches/branch.validator");
const {
  validateCreateRole,
  validateUpdateRole,
} = require("../../src/features/roles/role.validator");
const {
  validateUpdateProfile,
} = require("../../src/features/profile/profile.validator");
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

describe("Branch, Role, Profile & Password Validators", () => {
  it("validateCreateBranch normalizes branch_code and validates status boolean", async () => {
    const req = {
      body: { branch_name: "  Alex Branch  ", branch_code: " alex-01 " },
    };
    assert.equal(await runMiddleware(validateCreateBranch, req), null);
    assert.equal(req.body.branch_code, "ALEX-01");
    assert.equal(req.body.branch_name, "Alex Branch");

    const badStatus = await runMiddleware(validateUpdateBranchStatus, {
      body: { is_active: "true" },
    });
    assert.equal(badStatus.statusCode, 400);
  });

  it("validateCreateRole & validateUpdateRole enforce role_name format", async () => {
    const badRole = await runMiddleware(validateCreateRole, {
      body: { role_name: "123Invalid!" },
    });
    assert.equal(badRole.statusCode, 400);

    const goodRole = { body: { role_name: "  Shift_Lead " } };
    assert.equal(await runMiddleware(validateCreateRole, goodRole), null);
    assert.equal(goodRole.body.role_name, "shift_lead");

    const emptyUpdate = await runMiddleware(validateUpdateRole, { body: {} });
    assert.equal(emptyUpdate.statusCode, 400);
  });

  it("validateUpdateProfile blocks restricted fields and normalizes email", async () => {
    const restricted = await runMiddleware(validateUpdateProfile, {
      body: { role_id: 1 },
    });
    assert.equal(restricted.statusCode, 400);

    const req = { body: { full_name: " New Name ", email: " NEW@Test.Com " } };
    assert.equal(await runMiddleware(validateUpdateProfile, req), null);
    assert.deepEqual(req.body, { full_name: "New Name", email: "new@test.com" });
  });

  it("password management validators enforce strong password rules", async () => {
    const samePass = await runMiddleware(validateChangePassword, {
      body: { current_password: "Password1!", new_password: "Password1!" },
    });
    assert.equal(samePass.statusCode, 400);

    const forgotReq = { body: { email: " USER@Example.com " } };
    assert.equal(await runMiddleware(validateForgotPassword, forgotReq), null);
    assert.equal(forgotReq.body.email, "user@example.com");

    const badReset = await runMiddleware(validateResetPassword, {
      body: { token: "", new_password: "weak" },
    });
    assert.equal(badReset.statusCode, 400);
  });
});
