const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const {
  resolveScopedBranchId,
  withTransaction,
} = require("../../shared/utils/branch-scope");
const userRepository = require("../users/user.repository");
const productRepository = require("../products/product.repository");
const inventoryRepository = require("./inventory.repository");

const formatInventoryItem = (row) => ({
  ...row,
  quantity: Number(row.quantity),
  reserved_quantity: Number(row.reserved_quantity),
  available_quantity: Number(row.available_quantity),
  minimum_stock: Number(row.minimum_stock),
  purchase_price: Number(row.purchase_price),
  selling_price: Number(row.selling_price),
  is_expired: Boolean(row.is_expired),
});

const getInventory = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await inventoryRepository.findInventory({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map(formatInventoryItem);
};

const getMovements = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await inventoryRepository.findMovements({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map((r) => ({ ...r, quantity: Number(r.quantity) }));
};

const adjustInventory = async ({ branch_id, batch_id, delta, reason }, user) => {
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, {
    requireBranch: true,
  });

  const branch = await userRepository.findBranchById(targetBranchId);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive", 400);
  }

  const batch = await productRepository.findBatchById(batch_id);
  if (!batch) {
    throw new AppError("Batch not found", 404);
  }

  return withTransaction(pool, async (conn) => {
    const existing = await inventoryRepository.lockInventoryRow(
      conn,
      targetBranchId,
      batch_id,
    );

    const currentQty = existing ? Number(existing.quantity) : 0;
    const reservedQty = existing ? Number(existing.reserved_quantity) : 0;
    const newQty = currentQty + delta;

    if (newQty < 0 || newQty < reservedQty) {
      throw new AppError(
        "Insufficient unreserved stock for adjustment.",
        400,
      );
    }

    await inventoryRepository.upsertInventoryDelta(
      conn,
      targetBranchId,
      batch_id,
      delta,
    );

    const movementId = await inventoryRepository.insertStockMovement(conn, {
      branch_id: targetBranchId,
      batch_id,
      movement_type: "adjustment",
      quantity: Math.abs(delta),
      reference_type: "manual_adjustment",
      reference_id: null,
      performed_by: user.userId,
      notes: `${delta > 0 ? "+" : ""}${delta}: ${reason}`,
    });

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "INVENTORY_ADJUSTED",
        entityType: "inventory",
        entityId: existing ? existing.inventory_id : null,
        details: {
          branch_id: targetBranchId,
          batch_id,
          previous_quantity: currentQty,
          delta,
          new_quantity: newQty,
          reason,
        },
      },
      conn,
    );

    return {
      branch_id: targetBranchId,
      batch_id,
      previous_quantity: currentQty,
      new_quantity: newQty,
      reserved_quantity: reservedQty,
      available_quantity: newQty - reservedQty,
      movement_id: movementId,
    };
  });
};

module.exports = {
  getInventory,
  getMovements,
  adjustInventory,
};
