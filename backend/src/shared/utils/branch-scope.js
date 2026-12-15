const AppError = require("../errors/app-error");

/**
 * Resolves the effective branch_id for a request based on the user's role.
 * Admins may specify any branchId or omit it (null = all branches).
 * Non-admin users are strictly scoped to their assigned req.user.branchId.
 * @param {{ roleName?: string, branchId?: number|null }} user
 * @param {number|null} [requestedBranchId=null]
 * @param {{ requireBranch?: boolean }} [options]
 * @returns {number|null}
 */
const resolveScopedBranchId = (
  user,
  requestedBranchId = null,
  { requireBranch = false } = {},
) => {
  if (user.roleName === "admin") {
    if (!requireBranch) {
      return requestedBranchId ?? null;
    }
    const resolved = requestedBranchId ?? user.branchId ?? null;
    if (!resolved) {
      throw new AppError("branch_id is required.", 400);
    }
    return resolved;
  }

  if (!user.branchId) {
    throw new AppError("User is not assigned to a branch.", 403);
  }

  if (requestedBranchId && requestedBranchId !== user.branchId) {
    throw new AppError(
      "Access denied. You can only access resources in your assigned branch.",
      403,
    );
  }

  return user.branchId;
};

const commitListeners = new Set();

/**
 * Registers a lightweight callback to run after any MySQL transaction commits
 * (used e.g. to invalidate in-memory report caches without circular imports).
 * @param {() => void} listener
 */
const onTransactionCommit = (listener) => {
  if (typeof listener === "function") {
    commitListeners.add(listener);
  }
};

/**
 * Executes a callback inside a MySQL transaction using a dedicated pooled connection.
 * @template T
 * @param {import("mysql2/promise").Pool} pool
 * @param {(conn: import("mysql2/promise").PoolConnection) => Promise<T>} fn
 * @returns {Promise<T>}
 */
const withTransaction = async (pool, fn) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    for (const listener of commitListeners) {
      try {
        listener();
      } catch {
        // Post-commit cache hooks must never break a committed transaction
      }
    }
    return result;
  } catch (error) {
    try {
      await conn.rollback();
    } catch (rollbackError) {
      console.error("Transaction rollback failed:", rollbackError.message);
    }
    throw error;
  } finally {
    conn.release();
  }
};

module.exports = {
  resolveScopedBranchId,
  withTransaction,
  onTransactionCommit,
};
