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
      await purchaseRepository.createPurchaseItem(conn, {
        purchase_id: createdId,
        medicine_id: item.medicine_id,
        quantity: item.quantity,
        unit_cost: item.unit_cost,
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

      const batchId = await purchaseRepository.findOrCreateBatchTx(conn, {
        medicine_id: dbItem.medicine_id,
        batch_number: incoming.batch_number,
        expiry_date: incoming.expiry_date,
        purchase_price: Number(dbItem.unit_cost),
        selling_price:
          incoming.selling_price !== undefined
            ? incoming.selling_price
            : Number(dbItem.unit_cost),
      });

      await inventoryRepository.upsertInventoryDelta(
        conn,
        purchase.branch_id,
        batchId,
        incoming.received_quantity,
      );

      await inventoryRepository.insertStockMovement(conn, {
        branch_id: purchase.branch_id,
        batch_id: batchId,
        movement_type: "purchase",
        quantity: incoming.received_quantity,
        reference_type: "purchase",
        reference_id: purchaseId,
        performed_by: user.userId,
        notes: `Received from purchase #${purchaseId}`,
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

module.exports = {
  getPurchases,
  getPurchaseById,
  createPurchase,
  approvePurchase,
  rejectPurchase,
  cancelPurchase,
  receivePurchase,
};
