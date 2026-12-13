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

const getScraps = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await inventoryRepository.findScraps({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map((r) => ({
    ...r,
    quantity: Number(r.quantity),
    unit_cost: Number(r.unit_cost),
    total_loss: Number(r.total_loss),
  }));
};

const createScrap = async ({ branch_id, batch_id, quantity, reason, notes }, user) => {
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, {
    requireBranch: true,
  });

  const branch = await userRepository.findBranchById(targetBranchId);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive.", 400);
  }

  const batch = await productRepository.findBatchById(batch_id);
  if (!batch) {
    throw new AppError("Batch not found.", 404);
  }

  return withTransaction(pool, async (conn) => {
    const existing = await inventoryRepository.lockInventoryRow(
      conn,
      targetBranchId,
      batch_id,
    );

    const currentQty = existing ? Number(existing.quantity) : 0;
    const reservedQty = existing ? Number(existing.reserved_quantity) : 0;
    const availableQty = currentQty - reservedQty;

    if (quantity > availableQty) {
      throw new AppError(
        `Insufficient unreserved stock to scrap. Available: ${availableQty}, requested: ${quantity}.`,
        400,
      );
    }

    const unitCost = Number(batch.purchase_price || 0);
    const totalLoss = Number((unitCost * quantity).toFixed(2));

    await inventoryRepository.upsertInventoryDelta(
      conn,
      targetBranchId,
      batch_id,
      -quantity,
    );

    const scrapId = await inventoryRepository.insertScrap(conn, {
      branch_id: targetBranchId,
      batch_id,
      quantity,
      unit_cost: unitCost,
      total_loss: totalLoss,
      reason,
      notes,
      performed_by: user.userId,
    });

    const movementId = await inventoryRepository.insertStockMovement(conn, {
      branch_id: targetBranchId,
      batch_id,
      movement_type: "scrap",
      quantity,
      reference_type: "scrap",
      reference_id: scrapId,
      performed_by: user.userId,
      notes: `Scrap (${reason})${notes ? `: ${notes}` : ""}`,
    });

    await inventoryRepository.updateScrapMovementId(conn, scrapId, movementId);

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "INVENTORY_SCRAPPED",
        entityType: "inventory_scrap",
        entityId: scrapId,
        details: {
          branch_id: targetBranchId,
          batch_id,
          quantity,
          unit_cost: unitCost,
          total_loss: totalLoss,
          reason,
          notes,
          movement_id: movementId,
          previous_quantity: currentQty,
          new_quantity: currentQty - quantity,
        },
      },
      conn,
    );

    return {
      scrap_id: scrapId,
      branch_id: targetBranchId,
      batch_id,
      quantity,
      unit_cost: unitCost,
      total_loss: totalLoss,
      reason,
      notes,
      movement_id: movementId,
      previous_quantity: currentQty,
      new_quantity: currentQty - quantity,
    };
  });
};

const getCycleCounts = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return inventoryRepository.findCycleCounts({
    ...filters,
    branchId: scopedBranchId,
  });
};

const createCycleCount = async ({ branch_id, items, notes }, user) => {
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, {
    requireBranch: true,
  });

  const branch = await userRepository.findBranchById(targetBranchId);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive.", 400);
  }

  // Sort by batch_id ascending to guarantee deterministic row-lock ordering (no deadlocks)
  const sortedItems = [...items].sort((a, b) => a.batch_id - b.batch_id);
  const batchesById = new Map();
  for (const item of sortedItems) {
    const batch = await productRepository.findBatchById(item.batch_id);
    if (!batch) {
      throw new AppError(`Batch #${item.batch_id} not found.`, 404);
    }
    batchesById.set(item.batch_id, batch);
  }

  return withTransaction(pool, async (conn) => {
    const evaluated = [];
    let totalVarianceUnits = 0;
    let totalVarianceValue = 0;

    for (const item of sortedItems) {
      const existing = await inventoryRepository.lockInventoryRow(
        conn,
        targetBranchId,
        item.batch_id,
      );
      const systemQty = existing ? Number(existing.quantity) : 0;
      const reservedQty = existing ? Number(existing.reserved_quantity) : 0;

      if (item.counted_quantity < reservedQty) {
        throw new AppError(
          `Counted quantity (${item.counted_quantity}) for batch #${item.batch_id} cannot be less than reserved quantity (${reservedQty}).`,
          400,
        );
      }

      const batch = batchesById.get(item.batch_id);
      const unitCost = Number(batch.purchase_price || 0);
      const varianceQty = item.counted_quantity - systemQty;
      const varianceValue = Number((varianceQty * unitCost).toFixed(2));

      totalVarianceUnits += varianceQty;
      totalVarianceValue = Number((totalVarianceValue + varianceValue).toFixed(2));

      evaluated.push({
        batch_id: item.batch_id,
        system_quantity: systemQty,
        counted_quantity: item.counted_quantity,
        variance_quantity: varianceQty,
        unit_cost: unitCost,
        variance_value: varianceValue,
        notes: item.notes,
      });
    }

    const countId = await inventoryRepository.insertCycleCount(conn, {
      branch_id: targetBranchId,
      status: "applied",
      total_items: evaluated.length,
      total_variance_units: totalVarianceUnits,
      total_variance_value: totalVarianceValue,
      notes,
      performed_by: user.userId,
    });

    const savedItems = [];
    for (const row of evaluated) {
      let movementId = null;

      if (row.variance_quantity !== 0) {
        await inventoryRepository.upsertInventoryDelta(
          conn,
          targetBranchId,
          row.batch_id,
          row.variance_quantity,
        );

        movementId = await inventoryRepository.insertStockMovement(conn, {
          branch_id: targetBranchId,
          batch_id: row.batch_id,
          movement_type: row.variance_quantity > 0 ? "adjustment_in" : "adjustment_out",
          quantity: Math.abs(row.variance_quantity),
          reference_type: "cycle_count",
          reference_id: countId,
          performed_by: user.userId,
          notes: `Cycle Count #${countId} (${row.system_quantity} -> ${row.counted_quantity})${row.notes ? `: ${row.notes}` : ""}`,
        });
      }

      const countItemId = await inventoryRepository.insertCycleCountItem(conn, {
        count_id: countId,
        batch_id: row.batch_id,
        system_quantity: row.system_quantity,
        counted_quantity: row.counted_quantity,
        variance_quantity: row.variance_quantity,
        unit_cost: row.unit_cost,
        variance_value: row.variance_value,
        movement_id: movementId,
        notes: row.notes,
      });

      savedItems.push({
        count_item_id: countItemId,
        ...row,
        movement_id: movementId,
      });
    }

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "CYCLE_COUNT_APPLIED",
        entityType: "cycle_count",
        entityId: countId,
        details: {
          branch_id: targetBranchId,
          total_items: evaluated.length,
          total_variance_units: totalVarianceUnits,
          total_variance_value: totalVarianceValue,
          notes,
        },
      },
      conn,
    );

    return {
      count_id: countId,
      branch_id: targetBranchId,
      status: "applied",
      total_items: evaluated.length,
      total_variance_units: totalVarianceUnits,
      total_variance_value: totalVarianceValue,
      notes,
      items: savedItems,
    };
  });
};

module.exports = {
  getInventory,
  getMovements,
  adjustInventory,
  getScraps,
  createScrap,
  getCycleCounts,
  createCycleCount,
};
