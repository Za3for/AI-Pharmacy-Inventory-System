const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const {
  resolveScopedBranchId,
  withTransaction,
} = require("../../shared/utils/branch-scope");
const userRepository = require("../users/user.repository");
const supplierRepository = require("../suppliers/supplier.repository");
const productRepository = require("../products/product.repository");
const inventoryRepository = require("../inventory/inventory.repository");
const purchaseRepository = require("./purchase.repository");

const formatPurchase = (p, items = null) => ({
  ...p,
  total_amount: Number(p.total_amount),
  ...(items && {
    items: items.map((i) => ({
      ...i,
      quantity: Number(i.quantity),
      received_quantity: Number(i.received_quantity),
      unit_cost: Number(i.unit_cost),
    })),
  }),
});

const getPurchases = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await purchaseRepository.findAll({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map((p) => formatPurchase(p));
};

const getPurchaseById = async (purchaseId, user) => {
  const purchase = await purchaseRepository.findById(purchaseId);
  if (!purchase) throw new AppError("Purchase order not found", 404);

  resolveScopedBranchId(user, purchase.branch_id);
  const items = await purchaseRepository.findItemsByPurchaseId(purchaseId);
  return formatPurchase(purchase, items);
};

const createPurchase = async ({ branch_id, supplier_id, items, notes }, user) => {
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, {
    requireBranch: true,
  });

  const branch = await userRepository.findBranchById(targetBranchId);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive", 400);
  }

  const supplier = await supplierRepository.findById(supplier_id);
  if (!supplier || !supplier.is_active) {
    throw new AppError("Supplier not found or inactive", 400);
  }

  for (const item of items) {
    const med = await productRepository.findMedicineById(item.medicine_id);
    if (!med || !med.is_active) {
      throw new AppError(`Medicine ${item.medicine_id} not found or inactive`, 400);
    }
  }

  const totalAmount = Number(
    items
      .reduce((sum, item) => sum + item.quantity * item.unit_cost, 0)
      .toFixed(2),
  );

  const purchaseId = await withTransaction(pool, async (conn) => {
    const createdId = await purchaseRepository.createPurchase(conn, {
      branch_id: targetBranchId,
      supplier_id,
      requested_by: user.userId,
      total_amount: totalAmount,
      notes,
    });

    for (const item of items) {
      const itemNetCost = computeNetUnitCost({
        quantity: item.quantity,
        publicPrice: item.public_price ?? null,
        discountPercent: item.discount_percent ?? 0,
        bonusQuantity: item.bonus_quantity ?? 0,
        unitCost: item.unit_cost,
      });
      await purchaseRepository.createPurchaseItem(conn, {
        purchase_id: createdId,
        medicine_id: item.medicine_id,
        quantity: item.quantity,
        unit_cost: item.unit_cost,
        public_price: item.public_price ?? null,
        discount_percent: item.discount_percent ?? 0,
        bonus_quantity: item.bonus_quantity ?? 0,
        net_unit_cost: itemNetCost,
      });
    }

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "PURCHASE_CREATED",
        entityType: "purchase",
        entityId: createdId,
        details: { branch_id: targetBranchId, supplier_id, total_amount: totalAmount },
      },
      conn,
    );

    return createdId;
  });

  return getPurchaseById(purchaseId, user);
};

const approvePurchase = async (purchaseId, user) => {
  await withTransaction(pool, async (conn) => {
    const purchase = await purchaseRepository.lockPurchaseForUpdate(conn, purchaseId);
    if (!purchase) throw new AppError("Purchase order not found", 404);

    resolveScopedBranchId(user, purchase.branch_id);

    if (purchase.status !== "pending") {
      throw new AppError("Only pending purchase orders can be approved.", 400);
    }

    await purchaseRepository.updatePurchaseApproval(conn, purchaseId, "approved", user.userId);
    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "PURCHASE_APPROVED",
        entityType: "purchase",
        entityId: purchaseId,
        details: { branch_id: purchase.branch_id },
      },
      conn,
    );
  });

  return getPurchaseById(purchaseId, user);
};

const rejectPurchase = async (purchaseId, user) => {
  await withTransaction(pool, async (conn) => {
    const purchase = await purchaseRepository.lockPurchaseForUpdate(conn, purchaseId);
    if (!purchase) throw new AppError("Purchase order not found", 404);

    resolveScopedBranchId(user, purchase.branch_id);

    if (purchase.status !== "pending") {
      throw new AppError("Only pending purchase orders can be rejected.", 400);
    }

    await purchaseRepository.updatePurchaseApproval(conn, purchaseId, "rejected", user.userId);
    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "PURCHASE_REJECTED",
        entityType: "purchase",
        entityId: purchaseId,
        details: { branch_id: purchase.branch_id },
      },
      conn,
    );
  });

  return getPurchaseById(purchaseId, user);
};

const cancelPurchase = async (purchaseId, user) => {
  await withTransaction(pool, async (conn) => {
    const purchase = await purchaseRepository.lockPurchaseForUpdate(conn, purchaseId);
    if (!purchase) throw new AppError("Purchase order not found", 404);

    resolveScopedBranchId(user, purchase.branch_id);

    if (!["pending", "approved", "ordered"].includes(purchase.status)) {
      throw new AppError(
        `Cannot cancel a purchase order with status '${purchase.status}'.`,
        400,
      );
    }

    await purchaseRepository.updatePurchaseStatus(conn, purchaseId, "cancelled");
    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "PURCHASE_CANCELLED",
        entityType: "purchase",
        entityId: purchaseId,
        details: { previous_status: purchase.status },
      },
      conn,
    );
  });

  return getPurchaseById(purchaseId, user);
};

/**
 * Computes true blended Net Unit Cost across paid + bonus units (prevents zero-cost bonus distortion):
 *   NetUnitCost = (PaidQty * BasePrice * (1 - Discount/100)) / (PaidQty + BonusQty)
 */
const computeNetUnitCost = ({
  quantity,
  publicPrice = null,
  discountPercent = 0,
  bonusQuantity = 0,
  unitCost = 0,
}) => {
  const paidQty = Number(quantity || 0);
  const bonusQty = Math.max(0, Number(bonusQuantity || 0));
  const totalQty = paidQty + bonusQty;
  if (paidQty <= 0 || totalQty <= 0) return 0;

  const disc = Math.max(0, Math.min(99.99, Number(discountPercent || 0)));
  const hasPublicPrice = publicPrice !== null && publicPrice !== undefined && Number(publicPrice) > 0;
  const baseUnit = hasPublicPrice ? Number(publicPrice) : Number(unitCost || 0);
  const effectiveUnit = hasPublicPrice || disc > 0 ? baseUnit * (1 - disc / 100) : baseUnit;
  return Number(((paidQty * effectiveUnit) / totalQty).toFixed(4));
};

const receivePurchase = async (purchaseId, itemsToReceive, user) => {
  await withTransaction(pool, async (conn) => {
    const purchase = await purchaseRepository.lockPurchaseForUpdate(conn, purchaseId);
    if (!purchase) throw new AppError("Purchase order not found", 404);

    resolveScopedBranchId(user, purchase.branch_id);

    if (!["approved", "ordered", "partially_received"].includes(purchase.status)) {
      throw new AppError(
        `Purchase order with status '${purchase.status}' cannot receive stock.`,
        400,
      );
    }

    const dbItems = await purchaseRepository.lockPurchaseItemsForUpdate(conn, purchaseId);
    const itemsMap = new Map(dbItems.map((i) => [i.purchase_item_id, i]));
    const canOverride3Way = ["admin", "manager"].includes(user?.roleName);
    const threeWayOverrides = [];

    for (const incoming of itemsToReceive) {
      const dbItem = itemsMap.get(incoming.purchase_item_id);
      if (!dbItem) {
        throw new AppError(
          `Purchase item ${incoming.purchase_item_id} does not belong to this purchase order.`,
          400,
        );
      }

      const remaining = Number(dbItem.quantity) - Number(dbItem.received_quantity);
      if (incoming.received_quantity > remaining) {
        throw new AppError(
          `Cannot receive ${incoming.received_quantity} for item ${dbItem.purchase_item_id}; only ${remaining} remaining.`,
          400,
        );
      }

      // M6.1: 3-Way Matching — block supplier invoice overbilling unless manager/admin overrides
      const poUnitCost = Number(dbItem.unit_cost || 0);
      if (
        incoming.invoiced_unit_cost !== undefined &&
        poUnitCost > 0 &&
        Number(incoming.invoiced_unit_cost) > poUnitCost * 1.0001
      ) {
        if (!canOverride3Way || incoming.manager_override !== true) {
          throw new AppError(
            `3-Way Matching failed for item ${dbItem.purchase_item_id}: invoiced_unit_cost (${incoming.invoiced_unit_cost}) exceeds PO unit_cost (${poUnitCost}). Manager override required.`,
            400,
          );
        }
        threeWayOverrides.push({
          purchase_item_id: dbItem.purchase_item_id,
          po_unit_cost: poUnitCost,
          invoiced_unit_cost: Number(incoming.invoiced_unit_cost),
        });
      }

      const bonusQty = Math.max(0, Number(incoming.bonus_quantity || 0));
      const totalStockUnits = incoming.received_quantity + bonusQty;
      const effectivePublicPrice =
        incoming.public_price !== undefined ? Number(incoming.public_price) : dbItem.public_price;
      const effectiveDiscount =
        incoming.discount_percent !== undefined
          ? Number(incoming.discount_percent)
          : Number(dbItem.discount_percent || 0);
      const effectiveBaseCost =
        incoming.invoiced_unit_cost !== undefined ? Number(incoming.invoiced_unit_cost) : poUnitCost;

      const netUnitCost = computeNetUnitCost({
        quantity: incoming.received_quantity,
        publicPrice: effectivePublicPrice,
        discountPercent: effectiveDiscount,
        bonusQuantity: bonusQty,
        unitCost: effectiveBaseCost,
      });

      let resolvedSellingPrice =
        incoming.selling_price !== undefined ? Number(incoming.selling_price) : null;
      if (resolvedSellingPrice === null) {
        if (effectivePublicPrice !== null && effectivePublicPrice !== undefined && Number(effectivePublicPrice) > 0) {
          resolvedSellingPrice = Number(effectivePublicPrice);
        } else {
          const [latestBatch] = await conn.execute(
            `SELECT selling_price FROM batches WHERE medicine_id = ? AND selling_price > 0 ORDER BY batch_id DESC LIMIT 1`,
            [dbItem.medicine_id],
          );
          const histSelling = Number(latestBatch?.[0]?.selling_price || 0);
          resolvedSellingPrice = histSelling > 0 ? histSelling : Number(dbItem.unit_cost || 0);
        }
      }
      if (!Number.isFinite(resolvedSellingPrice) || resolvedSellingPrice <= 0) {
        throw new AppError(
          `A positive selling_price is required to receive purchase item ${dbItem.purchase_item_id}.`,
          400,
        );
      }

      const batchId = await purchaseRepository.findOrCreateBatchTx(conn, {
        medicine_id: dbItem.medicine_id,
        batch_number: incoming.batch_number,
        expiry_date: incoming.expiry_date,
        purchase_price: Number(netUnitCost.toFixed(2)),
        selling_price: resolvedSellingPrice,
      });

      await inventoryRepository.upsertInventoryDelta(
        conn,
        purchase.branch_id,
        batchId,
        totalStockUnits,
      );

      await inventoryRepository.insertStockMovement(conn, {
        branch_id: purchase.branch_id,
        batch_id: batchId,
        movement_type: "purchase",
        quantity: totalStockUnits,
        reference_type: "purchase",
        reference_id: purchaseId,
        performed_by: user.userId,
        notes:
          bonusQty > 0
            ? `Received from purchase #${purchaseId} (${incoming.received_quantity} paid + ${bonusQty} bonus, net cost ${netUnitCost.toFixed(2)})`
            : `Received from purchase #${purchaseId}`,
      });

      await purchaseRepository.incrementPurchaseItemReceived(
        conn,
        dbItem.purchase_item_id,
        incoming.received_quantity,
      );
      dbItem.received_quantity =
        Number(dbItem.received_quantity) + incoming.received_quantity;
    }

    const allReceived = dbItems.every(
      (i) => Number(i.received_quantity) >= Number(i.quantity),
    );
    const nextStatus = allReceived ? "received" : "partially_received";

    await purchaseRepository.updatePurchaseStatus(conn, purchaseId, nextStatus);
    if (threeWayOverrides.length > 0) {
      await auditLogger.logAudit(
        {
          userId: user.userId,
          action: "PURCHASE_3WAY_OVERRIDE",
          entityType: "purchase",
          entityId: purchaseId,
          details: { overrides: threeWayOverrides },
        },
        conn,
      );
    }
    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "PURCHASE_RECEIVED",
        entityType: "purchase",
        entityId: purchaseId,
        details: { status: nextStatus, items_count: itemsToReceive.length },
      },
      conn,
    );
  });

  return getPurchaseById(purchaseId, user);
};

const getSupplierReturns = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return purchaseRepository.findSupplierReturns({
    ...filters,
    branchId: scopedBranchId,
  });
};

const createSupplierReturn = async (
  { branch_id, supplier_id, purchase_id, reason, notes, items },
  user,
) => {
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, {
    requireBranch: true,
  });

  const branch = await userRepository.findBranchById(targetBranchId);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive.", 400);
  }

  const supplier = await supplierRepository.findById(supplier_id);
  if (!supplier || !supplier.is_active) {
    throw new AppError("Supplier not found or inactive.", 400);
  }

  if (purchase_id) {
    const po = await purchaseRepository.findById(purchase_id);
    if (!po) {
      throw new AppError("Referenced purchase order not found.", 404);
    }
    if (Number(po.branch_id) !== Number(targetBranchId)) {
      throw new AppError("Purchase order does not belong to the target branch.", 400);
    }
  }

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
    let totalAmount = 0;

    for (const item of sortedItems) {
      const existing = await inventoryRepository.lockInventoryRow(
        conn,
        targetBranchId,
        item.batch_id,
      );
      const currentQty = existing ? Number(existing.quantity) : 0;
      const reservedQty = existing ? Number(existing.reserved_quantity) : 0;
      const availableQty = currentQty - reservedQty;

      if (item.quantity > availableQty) {
        throw new AppError(
          `Insufficient unreserved stock for batch #${item.batch_id}. Available: ${availableQty}, requested: ${item.quantity}.`,
          400,
        );
      }

      const batch = batchesById.get(item.batch_id);
      const unitCost =
        item.unit_cost !== undefined ? Number(item.unit_cost) : Number(batch.purchase_price || 0);
      const lineTotal = Number((unitCost * item.quantity).toFixed(2));
      totalAmount = Number((totalAmount + lineTotal).toFixed(2));

      evaluated.push({
        batch_id: item.batch_id,
        quantity: item.quantity,
        unit_cost: unitCost,
        line_total: lineTotal,
      });
    }

    const returnId = await purchaseRepository.insertSupplierReturn(conn, {
      branch_id: targetBranchId,
      supplier_id,
      purchase_id: purchase_id ?? null,
      reason,
      total_amount: totalAmount,
      notes,
      performed_by: user.userId,
    });

    const savedItems = [];
    for (const row of evaluated) {
      await inventoryRepository.upsertInventoryDelta(
        conn,
        targetBranchId,
        row.batch_id,
        -row.quantity,
      );
      await inventoryRepository.reconcileSellableLocationsTx?.(
        conn,
        targetBranchId,
        row.batch_id,
        null,
        { includeNonSellable: true, preferNonSellableFirst: true },
      );

      const movementId = await inventoryRepository.insertStockMovement(conn, {
        branch_id: targetBranchId,
        batch_id: row.batch_id,
        movement_type: "supplier_return",
        quantity: row.quantity,
        reference_type: "supplier_return",
        reference_id: returnId,
        performed_by: user.userId,
        notes: `Return to ${supplier.supplier_name} (${reason})${notes ? `: ${notes}` : ""}`,
      });

      const returnItemId = await purchaseRepository.insertSupplierReturnItem(conn, {
        return_id: returnId,
        batch_id: row.batch_id,
        quantity: row.quantity,
        unit_cost: row.unit_cost,
        line_total: row.line_total,
        movement_id: movementId,
      });

      savedItems.push({
        return_item_id: returnItemId,
        ...row,
        movement_id: movementId,
      });
    }

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "SUPPLIER_RETURN_CREATED",
        entityType: "supplier_return",
        entityId: returnId,
        details: {
          branch_id: targetBranchId,
          supplier_id,
          purchase_id: purchase_id ?? null,
          reason,
          total_amount: totalAmount,
          items_count: savedItems.length,
        },
      },
      conn,
    );

    return {
      return_id: returnId,
      branch_id: targetBranchId,
      supplier_id,
      purchase_id: purchase_id ?? null,
      status: "completed",
      reason,
      total_amount: totalAmount,
      notes,
      items: savedItems,
    };
  });
};

module.exports = {
  computeNetUnitCost,
  getPurchases,
  getPurchaseById,
  createPurchase,
  approvePurchase,
  rejectPurchase,
  cancelPurchase,
  receivePurchase,
  getSupplierReturns,
  createSupplierReturn,
};
