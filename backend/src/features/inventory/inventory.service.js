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
  effective_min_stock: Number(row.effective_min_stock ?? row.minimum_stock),
  orderpoint_max_quantity:
    row.orderpoint_max_quantity !== null && row.orderpoint_max_quantity !== undefined
      ? Number(row.orderpoint_max_quantity)
      : null,
  order_multiple: Number(row.order_multiple || 1),
  lead_time_days: Number(row.lead_time_days ?? 3),
  removal_days_before_expiry: Number(row.removal_days_before_expiry || 0),
  purchase_price: Number(row.purchase_price),
  selling_price: Number(row.selling_price),
  is_expired: Boolean(row.is_expired),
  is_past_removal_date: Boolean(row.is_past_removal_date),
});

const getInventory = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const res = await inventoryRepository.findInventory({
    ...filters,
    branchId: scopedBranchId,
  });
  if (res && !Array.isArray(res) && Array.isArray(res.rows)) {
    return {
      items: res.rows.map(formatInventoryItem),
      pagination: res.pagination,
    };
  }
  return res.map(formatInventoryItem);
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
    if (delta < 0) {
      await inventoryRepository.reconcileSellableLocationsTx?.(
        conn,
        targetBranchId,
        batch_id,
        newQty,
        { includeNonSellable: true, preferNonSellableFirst: true },
      );
    }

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
    await inventoryRepository.reconcileSellableLocationsTx?.(
      conn,
      targetBranchId,
      batch_id,
      currentQty - quantity,
      { includeNonSellable: true, preferNonSellableFirst: true },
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
        if (row.variance_quantity < 0) {
          await inventoryRepository.reconcileSellableLocationsTx?.(
            conn,
            targetBranchId,
            row.batch_id,
            row.counted_quantity,
            { includeNonSellable: true, preferNonSellableFirst: true },
          );
        }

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

const getOrderpoints = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await inventoryRepository.findOrderpoints({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map((r) => ({
    ...r,
    min_quantity: Number(r.min_quantity),
    max_quantity: Number(r.max_quantity),
    order_multiple: Number(r.order_multiple),
    lead_time_days: Number(r.lead_time_days),
    global_minimum_stock: Number(r.global_minimum_stock || 0),
    is_active: Boolean(r.is_active),
  }));
};

const upsertOrderpoint = async (payload, user) => {
  const targetBranchId = resolveScopedBranchId(user, payload.branch_id ?? null, {
    requireBranch: true,
  });

  const branch = await userRepository.findBranchById(targetBranchId);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive.", 400);
  }

  const med = await productRepository.findMedicineById(payload.medicine_id);
  if (!med) {
    throw new AppError("Medicine not found.", 404);
  }

  const saved = await inventoryRepository.upsertOrderpoint({
    ...payload,
    branch_id: targetBranchId,
    updated_by: user.userId,
  });

  await auditLogger.logAudit({
    userId: user.userId,
    action: "ORDERPOINT_UPSERTED",
    entityType: "branch_orderpoint",
    entityId: saved?.orderpoint_id ?? null,
    details: {
      branch_id: targetBranchId,
      medicine_id: payload.medicine_id,
      min_quantity: payload.min_quantity,
      max_quantity: payload.max_quantity,
      order_multiple: payload.order_multiple,
      lead_time_days: payload.lead_time_days,
    },
  });

  return {
    ...saved,
    min_quantity: Number(saved.min_quantity),
    max_quantity: Number(saved.max_quantity),
    order_multiple: Number(saved.order_multiple),
    lead_time_days: Number(saved.lead_time_days),
    is_active: Boolean(saved.is_active),
  };
};

const deleteOrderpoint = async (orderpointId, user) => {
  const existing = await inventoryRepository.findOrderpointById(orderpointId);
  if (!existing) {
    throw new AppError("Orderpoint rule not found.", 404);
  }
  // Enforce branch scope (prevents cross-branch IDOR delete)
  resolveScopedBranchId(user, Number(existing.branch_id), { requireBranch: true });

  await inventoryRepository.deleteOrderpoint(orderpointId);
  await auditLogger.logAudit({
    userId: user.userId,
    action: "ORDERPOINT_DELETED",
    entityType: "branch_orderpoint",
    entityId: orderpointId,
    details: { branch_id: existing.branch_id, medicine_id: existing.medicine_id },
  });
  return { deleted: true, orderpoint_id: Number(orderpointId) };
};

const getBranchLocations = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await inventoryRepository.findBranchLocations({ branchId: scopedBranchId });
  return rows.map((r) => ({
    ...r,
    is_sellable: Boolean(r.is_sellable),
    is_default: Boolean(r.is_default),
    is_active: Boolean(r.is_active),
    total_units: Number(r.total_units || 0),
    batch_count: Number(r.batch_count || 0),
  }));
};

const createBranchLocation = async (payload, user) => {
  const targetBranchId = resolveScopedBranchId(user, payload.branch_id ?? null, {
    requireBranch: true,
  });

  const branch = await userRepository.findBranchById(targetBranchId);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive.", 400);
  }

  const locationId = await withTransaction(pool, async (conn) => {
    if (payload.is_default) {
      await inventoryRepository.clearDefaultLocationTx(conn, targetBranchId);
    }
    const id = await inventoryRepository.createBranchLocationTx(conn, {
      ...payload,
      branch_id: targetBranchId,
    });
    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "BRANCH_LOCATION_CREATED",
        entityType: "branch_location",
        entityId: id,
        details: { branch_id: targetBranchId, ...payload },
      },
      conn,
    );
    return id;
  });

  const created = await inventoryRepository.findBranchLocationById(locationId);
  return {
    ...created,
    is_sellable: Boolean(created.is_sellable),
    is_default: Boolean(created.is_default),
    is_active: Boolean(created.is_active),
  };
};

const getLocationStock = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await inventoryRepository.findLocationStock({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map((r) => ({
    ...r,
    quantity: Number(r.quantity),
    is_sellable: Boolean(r.is_sellable),
  }));
};

const getLocationMoves = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await inventoryRepository.findLocationMoves({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map((r) => ({ ...r, quantity: Number(r.quantity) }));
};

const moveLocationStock = async (
  { branch_id, batch_id, from_location_id, to_location_id, quantity, notes },
  user,
) => {
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, {
    requireBranch: true,
  });

  const toLoc = await inventoryRepository.findBranchLocationById(to_location_id);
  if (!toLoc || !toLoc.is_active) {
    throw new AppError("Destination location not found or inactive.", 404);
  }
  if (Number(toLoc.branch_id) !== Number(targetBranchId)) {
    throw new AppError("Destination location does not belong to the target branch.", 403);
  }

  let fromLoc = null;
  if (from_location_id) {
    fromLoc = await inventoryRepository.findBranchLocationById(from_location_id);
    if (!fromLoc || !fromLoc.is_active) {
      throw new AppError("Source location not found or inactive.", 404);
    }
    if (Number(fromLoc.branch_id) !== Number(targetBranchId)) {
      throw new AppError("Source location does not belong to the target branch.", 403);
    }
  }

  return withTransaction(pool, async (conn) => {
    const invRow = await inventoryRepository.lockInventoryRow(conn, targetBranchId, batch_id);
    const branchTotalQty = invRow ? Number(invRow.quantity) : 0;
    if (branchTotalQty <= 0) {
      throw new AppError("No stock available in this branch for the selected batch.", 400);
    }

    if (from_location_id) {
      const fromStock = await inventoryRepository.lockLocationStockRow(
        conn,
        from_location_id,
        batch_id,
      );
      const fromQty = fromStock ? Number(fromStock.quantity) : 0;
      if (quantity > fromQty) {
        throw new AppError(
          `Insufficient stock in source location "${fromLoc.location_name}". Available: ${fromQty}, requested: ${quantity}.`,
          400,
        );
      }
      await inventoryRepository.upsertLocationStockDeltaTx(
        conn,
        targetBranchId,
        from_location_id,
        batch_id,
        -quantity,
      );
    } else {
      const allocatedSum = await inventoryRepository.getAllocatedSumForBatchTx(
        conn,
        targetBranchId,
        batch_id,
      );
      const unallocatedQty = branchTotalQty - allocatedSum;
      if (quantity > unallocatedQty) {
        throw new AppError(
          `Cannot allocate ${quantity} unit(s); only ${Math.max(0, unallocatedQty)} unallocated unit(s) remain in branch inventory.`,
          400,
        );
      }
    }

    await inventoryRepository.upsertLocationStockDeltaTx(
      conn,
      targetBranchId,
      to_location_id,
      batch_id,
      quantity,
    );

    const moveId = await inventoryRepository.insertLocationTransferTx(conn, {
      branch_id: targetBranchId,
      batch_id,
      from_location_id,
      to_location_id,
      quantity,
      notes,
      performed_by: user.userId,
    });

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "LOCATION_STOCK_MOVED",
        entityType: "location_transfer",
        entityId: moveId,
        details: {
          branch_id: targetBranchId,
          batch_id,
          from_location_id,
          to_location_id,
          quantity,
          notes,
        },
      },
      conn,
    );

    return {
      move_id: moveId,
      branch_id: targetBranchId,
      batch_id,
      from_location_id,
      to_location_id,
      quantity,
      notes,
    };
  });
};

const getReturnWindowBatches = async ({ branchId = null, minDays = 90, maxDays = 180, limit = 200 } = {}, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  return inventoryRepository.findReturnWindowBatches({
    branchId: scopedBranchId,
    minDays,
    maxDays,
    limit,
  });
};

const getDeadStockItems = async ({ branchId = null, idleDays = 90, limit = 50, offset = 0 } = {}, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  return inventoryRepository.findDeadStockItems({
    branchId: scopedBranchId,
    idleDays,
    limit,
    offset,
  });
};

const getBlindCycleCountTasks = async ({ branchId = null, limit = 50 } = {}, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null, {
    requireBranch: true,
  });
  return inventoryRepository.findBlindCycleCountClassATasks({
    branchId: scopedBranchId,
    limit,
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
  getOrderpoints,
  upsertOrderpoint,
  deleteOrderpoint,
  getBranchLocations,
  createBranchLocation,
  getLocationStock,
  getLocationMoves,
  moveLocationStock,
  getReturnWindowBatches,
  getDeadStockItems,
  getBlindCycleCountTasks,
};
