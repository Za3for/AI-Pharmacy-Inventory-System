const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const {
  resolveScopedBranchId,
  withTransaction,
} = require("../../shared/utils/branch-scope");
const shiftRepository = require("./shift.repository");

const canSeeShiftVariance = (user) => ["admin", "manager"].includes(user?.roleName);

const getCurrentShift = async (user) => {
  const branchId = user.roleName === "admin" ? user.branchId ?? null : user.branchId;
  const shift = await shiftRepository.findOpenShiftByUser(user.userId, branchId);
  if (!shift) return null;
  return {
    shift_id: shift.shift_id,
    branch_id: shift.branch_id,
    branch_name: shift.branch_name,
    opened_by: shift.opened_by,
    opening_cash: Number(shift.opening_cash || 0),
    status: shift.status,
    notes: shift.notes,
    opened_at: shift.opened_at,
  };
};

const openShift = async ({ branch_id, opening_cash = 0, notes = null }, user) => {
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, {
    requireBranch: true,
  });

  return withTransaction(pool, async (conn) => {
    if (typeof shiftRepository.lockUserForShiftOpenTx === "function") {
      await shiftRepository.lockUserForShiftOpenTx(conn, user.userId);
    }
    const existing = await shiftRepository.lockLatestOpenShiftByUserForUpdate(conn, user.userId);
    if (existing) {
      throw new AppError(
        `You already have an open shift (#${existing.shift_id}). Close it before opening a new shift.`,
        409,
      );
    }

    const shiftId = await shiftRepository.createShiftTx(conn, {
      branch_id: targetBranchId,
      opened_by: user.userId,
      opening_cash,
      notes,
    });

    await shiftRepository.insertCashLedgerEntryTx(conn, {
      shift_id: shiftId,
      branch_id: targetBranchId,
      entry_type: "opening_float",
      amount: opening_cash,
      reference_type: "shift",
      reference_id: shiftId,
      notes: notes || "Shift opening float",
      created_by: user.userId,
    });

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "SHIFT_OPENED",
        entityType: "shift",
        entityId: shiftId,
        details: { branch_id: targetBranchId, opening_cash },
      },
      conn,
    );

    return {
      shift_id: shiftId,
      branch_id: targetBranchId,
      opened_by: user.userId,
      opening_cash: Number(opening_cash),
      status: "open",
      notes,
      opened_at: new Date().toISOString(),
    };
  });
};

const closeShift = async ({ shift_id, actual_cash, notes = null }, user) => {
  return withTransaction(pool, async (conn) => {
    const shift = shift_id
      ? await shiftRepository.lockShiftForUpdate(conn, shift_id)
      : await shiftRepository.lockLatestOpenShiftByUserForUpdate(conn, user.userId);

    if (!shift) {
      throw new AppError("Open shift not found.", 404);
    }

    // Branch isolation (prevents cross-branch IDOR)
    resolveScopedBranchId(user, shift.branch_id);

    // Non-managers/non-admins can ONLY close their own shift
    if (!canSeeShiftVariance(user) && Number(shift.opened_by) !== Number(user.userId)) {
      throw new AppError("Access denied. You can only close your own open shift.", 403);
    }

    if (shift.status !== "open") {
      throw new AppError(`Shift #${shift.shift_id} is already closed.`, 400);
    }

    const { cash_sales, cash_returns } = await shiftRepository.computeShiftNetCashMovementsTx(
      conn,
      {
        shiftId: shift.shift_id,
        branchId: shift.branch_id,
        openedBy: shift.opened_by,
        openedAt: shift.opened_at,
      },
    );

    const openingCash = Number(shift.opening_cash || 0);
    const expectedCash = Number((openingCash + cash_sales - cash_returns).toFixed(2));
    const actualCash = Number(Number(actual_cash).toFixed(2));
    const variance = Number((actualCash - expectedCash).toFixed(2));

    await shiftRepository.closeShiftTx(conn, {
      shift_id: shift.shift_id,
      closed_by: user.userId,
      expected_cash: expectedCash,
      actual_cash: actualCash,
      variance,
      notes,
    });

    await shiftRepository.insertCashLedgerEntryTx(conn, {
      shift_id: shift.shift_id,
      branch_id: shift.branch_id,
      entry_type: "closing_count",
      amount: actualCash,
      reference_type: "shift",
      reference_id: shift.shift_id,
      notes: notes || "Blind closing drawer count",
      created_by: user.userId,
    });

    if (variance !== 0) {
      await shiftRepository.insertCashLedgerEntryTx(conn, {
        shift_id: shift.shift_id,
        branch_id: shift.branch_id,
        entry_type: "variance_adjustment",
        amount: variance,
        reference_type: "shift",
        reference_id: shift.shift_id,
        notes: `Shift #${shift.shift_id} Z-Report variance (${variance > 0 ? "overage" : "shortage"})`,
        created_by: user.userId,
      });
    }

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "SHIFT_CLOSED",
        entityType: "shift",
        entityId: shift.shift_id,
        details: {
          branch_id: shift.branch_id,
          opened_by: shift.opened_by,
          opening_cash: openingCash,
          cash_sales,
          cash_returns,
          expected_cash: expectedCash,
          actual_cash: actualCash,
          variance,
        },
      },
      conn,
    );

    const baseResponse = {
      shift_id: shift.shift_id,
      branch_id: shift.branch_id,
      opening_cash: openingCash,
      actual_cash: actualCash,
      status: "closed",
      closed_at: new Date().toISOString(),
    };

    // Blind Z-Report: hide expected_cash and variance from cashiers/pharmacists
    if (!canSeeShiftVariance(user)) {
      return {
        ...baseResponse,
        blind_close: true,
      };
    }

    return {
      ...baseResponse,
      cash_sales,
      cash_returns,
      expected_cash: expectedCash,
      variance,
      blind_close: false,
    };
  });
};

const listShifts = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return shiftRepository.findShifts({
    ...filters,
    branchId: scopedBranchId,
  });
};

module.exports = {
  getCurrentShift,
  openShift,
  closeShift,
  listShifts,
};
