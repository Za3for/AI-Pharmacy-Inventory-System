const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const {
  resolveScopedBranchId,
  withTransaction,
} = require("../../shared/utils/branch-scope");
const userRepository = require("../users/user.repository");
const productRepository = require("../products/product.repository");
const inventoryRepository = require("../inventory/inventory.repository");
const saleRepository = require("./sale.repository");
const complianceRepository = require("../compliance/compliance.repository");

const getSales = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await saleRepository.findSales({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map((r) => ({
    ...r,
    quantity: Number(r.quantity),
    selling_price: Number(r.selling_price),
    line_total: Number(r.line_total),
  }));
};

const recordSale = async (
  {
    branch_id,
    items,
    notes,
    idempotency_key = null,
    payment_method = "cash",
    sales_channel = "POS_DIRECT",
    cash_amount,
    card_amount = 0,
    insurance_copay = 0,
    insurance_claim = 0,
    insurer_name = "Medical Insurance",
    policy_number = null,
    rider_name = "Delivery Rider",
  },
  user,
) => {
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, {
    requireBranch: true,
  });

  // M8.1: Offline-First Idempotency replay protection (prevents duplicate stock deduction)
  if (idempotency_key) {
    const existingReceipt = await saleRepository.findIdempotentSale(idempotency_key, targetBranchId);
    if (existingReceipt) {
      return { ...existingReceipt, idempotent_replay: true };
    }
  }

  const branch = await userRepository.findBranchById(targetBranchId);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive", 400);
  }

  for (const item of items) {
    const med = await productRepository.findMedicineById(item.medicine_id);
    if (!med || !med.is_active) {
      throw new AppError(`Medicine ${item.medicine_id} not found or inactive`, 400);
    }
  }

  return withTransaction(pool, async (conn) => {
    const saleId = await saleRepository.createSaleInvoice(conn, {
      branch_id: targetBranchId,
      sold_by: user.userId,
      total_amount: 0,
      notes: notes ?? null,
    });

    const allocations = [];
    let grandTotal = 0;

    // Sort items deterministically to avoid row-lock deadlocks across concurrent multi-item sales.
    const orderedItems = [...items].sort(
      (a, b) => a.medicine_id - b.medicine_id || (a.batch_id || 0) - (b.batch_id || 0),
    );

    for (const item of orderedItems) {
      if (item.batch_id) {
        const batchInv = await saleRepository.lockBatchInventoryForSale(
          conn,
          targetBranchId,
          item.batch_id,
        );

        if (!batchInv || Number(batchInv.medicine_id) !== item.medicine_id) {
          throw new AppError(
            `Batch ${item.batch_id} is not available in branch ${targetBranchId} for medicine ${item.medicine_id}.`,
            400,
          );
        }

        if (batchInv.is_expired) {
          throw new AppError(
            `Batch ${batchInv.batch_number} is expired and cannot be sold.`,
            400,
          );
        }

        if (batchInv.is_past_removal_date) {
          const remDate = batchInv.effective_removal_date
            ? String(batchInv.effective_removal_date).slice(0, 10)
            : "";
          throw new AppError(
            `Batch ${batchInv.batch_number} has reached its shelf removal date${remDate ? ` (${remDate})` : ""} and cannot be sold.`,
            400,
          );
        }

        if (Number(batchInv.available_quantity) < item.quantity) {
          throw new AppError(
            `Insufficient available stock in batch ${batchInv.batch_number}.`,
            400,
          );
        }

        const unitPrice = Number(batchInv.selling_price);
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
          throw new AppError(
            `Batch ${batchInv.batch_number} has an invalid selling price (${unitPrice}) and cannot be sold.`,
            400,
          );
        }

        await saleRepository.deductInventoryQuantity(
          conn,
          batchInv.inventory_id,
          item.quantity,
        );
        await inventoryRepository.reconcileSellableLocationsTx?.(
          conn,
          targetBranchId,
          batchInv.batch_id,
          Number(batchInv.quantity) - item.quantity,
        );
        const movementId = await inventoryRepository.insertStockMovement(conn, {
          branch_id: targetBranchId,
          batch_id: batchInv.batch_id,
          movement_type: "sale",
          quantity: item.quantity,
          reference_type: "sale",
          reference_id: saleId,
          performed_by: user.userId,
          notes: notes ?? null,
        });

        const lineTotal = Number((item.quantity * unitPrice).toFixed(2));
        await saleRepository.createSaleItem(conn, {
          sale_id: saleId,
          batch_id: batchInv.batch_id,
          quantity: item.quantity,
          unit_price: unitPrice,
          line_total: lineTotal,
        });
        grandTotal = Number((grandTotal + lineTotal).toFixed(2));
        allocations.push({
          movement_id: movementId,
          medicine_id: item.medicine_id,
          batch_id: batchInv.batch_id,
          batch_number: batchInv.batch_number,
          quantity: item.quantity,
          unit_price: unitPrice,
          line_total: lineTotal,
        });
      } else {
        // Automatic FEFO allocation across non-expired batches
        const batches = await saleRepository.lockFefoBatchesForMedicine(
          conn,
          targetBranchId,
          item.medicine_id,
        );
        const totalAvailable = batches.reduce(
          (sum, b) => sum + Number(b.available_quantity),
          0,
        );

        if (totalAvailable < item.quantity) {
          throw new AppError(
            `Insufficient non-expired stock for medicine ${item.medicine_id}. Available: ${totalAvailable}.`,
            400,
          );
        }

        let remainingToDeduct = item.quantity;
        for (const batchInv of batches) {
          if (remainingToDeduct <= 0) break;
          const take = Math.min(
            remainingToDeduct,
            Number(batchInv.available_quantity),
          );

          const unitPrice = Number(batchInv.selling_price);
          if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
            throw new AppError(
              `Batch ${batchInv.batch_number} has an invalid selling price (${unitPrice}) and cannot be sold.`,
              400,
            );
          }

          await saleRepository.deductInventoryQuantity(conn, batchInv.inventory_id, take);
          await inventoryRepository.reconcileSellableLocationsTx?.(
            conn,
            targetBranchId,
            batchInv.batch_id,
            Number(batchInv.quantity) - take,
          );
          const movementId = await inventoryRepository.insertStockMovement(conn, {
            branch_id: targetBranchId,
            batch_id: batchInv.batch_id,
            movement_type: "sale",
            quantity: take,
            reference_type: "sale",
            reference_id: saleId,
            performed_by: user.userId,
            notes: notes ?? null,
          });

          const lineTotal = Number((take * unitPrice).toFixed(2));
          await saleRepository.createSaleItem(conn, {
            sale_id: saleId,
            batch_id: batchInv.batch_id,
            quantity: take,
            unit_price: unitPrice,
            line_total: lineTotal,
          });
          grandTotal = Number((grandTotal + lineTotal).toFixed(2));
          allocations.push({
            movement_id: movementId,
            medicine_id: item.medicine_id,
            batch_id: batchInv.batch_id,
            batch_number: batchInv.batch_number,
            quantity: take,
            unit_price: unitPrice,
            line_total: lineTotal,
          });
          remainingToDeduct -= take;
        }
      }
    }

    await saleRepository.updateSaleInvoiceTotal(conn, saleId, grandTotal);

    // M8.1: Enqueue async ETA e-Receipt (UUID + QR) without blocking POS
    const etaReceipt = await complianceRepository.enqueueEtaReceiptTx(conn, {
      branch_id: targetBranchId,
      sale_id: saleId,
      receipt_type: "SALE",
      total_amount: grandTotal,
    });

    // M8.1: Auto-create Insurance Claim (AR) or Delivery Rider Custody when applicable
    let claimId = null;
    if (Number(insurance_claim || 0) > 0) {
      claimId = await complianceRepository.createInsuranceClaimTx(conn, {
        branch_id: targetBranchId,
        sale_id: saleId,
        insurer_name,
        policy_number,
        copay_amount: Number(insurance_copay || 0),
        claim_amount: Number(insurance_claim),
        notes: notes ?? null,
      });
    }

    let deliveryInfo = null;
    if (payment_method === "delivery" || sales_channel === "DELIVERY") {
      deliveryInfo = await complianceRepository.createDeliveryCustodyTx(conn, {
        branch_id: targetBranchId,
        sale_id: saleId,
        rider_name,
        cod_amount: cash_amount !== undefined ? Number(cash_amount) : grandTotal,
        notes: notes ?? null,
      });
    }

    const receipt = {
      ...(saleId && { sale_id: saleId }),
      branch_id: targetBranchId,
      total_amount: grandTotal,
      payment_method,
      sales_channel,
      eta_uuid: etaReceipt.receipt_uuid,
      qr_payload: etaReceipt.qr_payload,
      ...(claimId ? { insurance_claim_id: claimId } : {}),
      ...(deliveryInfo?.delivery_code ? { delivery_code: deliveryInfo.delivery_code } : {}),
      items: allocations,
    };

    if (idempotency_key) {
      await saleRepository.saveIdempotentSaleTx(conn, {
        idempotency_key,
        branch_id: targetBranchId,
        sale_id: saleId,
        response: receipt,
        created_by: user.userId,
      });
    }

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "SALE_RECORDED",
        entityType: "sale",
        entityId: saleId ?? allocations[0]?.movement_id ?? null,
        details: {
          sale_id: saleId,
          branch_id: targetBranchId,
          total_amount: grandTotal,
          payment_method,
          sales_channel,
          eta_uuid: etaReceipt.receipt_uuid,
          items_count: allocations.length,
        },
      },
      conn,
    );

    return receipt;
  });
};

const recordReturn = async ({ branch_id, batch_id, quantity, notes }, user) => {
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
    const [[totals]] = await conn.execute(
      `SELECT
         COALESCE(SUM(CASE WHEN movement_type = 'sale' THEN quantity ELSE 0 END), 0) AS sold_qty,
         COALESCE(SUM(CASE WHEN movement_type = 'return' THEN quantity ELSE 0 END), 0) AS returned_qty
       FROM stock_movements
       WHERE branch_id = ? AND batch_id = ? FOR UPDATE`,
      [targetBranchId, batch_id],
    );
    const netReturnable = Number(totals?.sold_qty || 0) - Number(totals?.returned_qty || 0);
    if (netReturnable < quantity) {
      throw new AppError(
        `Return quantity (${quantity}) exceeds net returnable sold units (${Math.max(0, netReturnable)}) for this batch.`,
        400,
      );
    }

    await inventoryRepository.upsertInventoryDelta(
      conn,
      targetBranchId,
      batch_id,
      quantity,
    );

    // Policy (SUSP-01): Route customer-returned units into Quarantine (is_sellable = 0)
    // for pharmacist inspection before returning to sellable shelf or scrapping.
    let quarantineLocationId = null;
    try {
      const [qLocs] = await conn.execute(
        `SELECT location_id, location_code
         FROM branch_locations
         WHERE branch_id = ? AND is_active = 1 AND (location_type = 'quarantine' OR is_sellable = 0)
         ORDER BY (location_type = 'quarantine') DESC, location_id ASC
         LIMIT 1`,
        [targetBranchId],
      );
      if (qLocs?.[0]?.location_id) {
        quarantineLocationId = qLocs[0].location_id;
        const upsertLocFn =
          inventoryRepository.upsertLocationStockDeltaTx || inventoryRepository.upsertLocationStockDelta;
        if (typeof upsertLocFn === "function") {
          await upsertLocFn(conn, targetBranchId, quarantineLocationId, batch_id, quantity);
        }
      }
    } catch (err) {
      if (err?.code !== "ER_NO_SUCH_TABLE" && err?.errno !== 1146) {
        throw err;
      }
    }

    const movementId = await inventoryRepository.insertStockMovement(conn, {
      branch_id: targetBranchId,
      batch_id,
      movement_type: "return",
      quantity,
      reference_type: "sale_return",
      reference_id: null,
      performed_by: user.userId,
      notes: notes ?? "Customer return (quarantined for inspection)",
    });

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "SALE_RETURN_RECORDED",
        entityType: "sale_return",
        entityId: movementId,
        details: { branch_id: targetBranchId, batch_id, quantity, quarantine_location_id: quarantineLocationId },
      },
      conn,
    );

    return {
      movement_id: movementId,
      branch_id: targetBranchId,
      batch_id,
      quantity,
      quarantine_location_id: quarantineLocationId,
      refund_amount: Number((quantity * Number(batch.selling_price)).toFixed(2)),
    };
  });
};

const recordLostSale = async (
  { branch_id, medicine_id = null, medicine_name = null, requested_quantity = 1, notes = null },
  user,
) => {
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, {
    requireBranch: true,
  });

  const lostSaleId = await saleRepository.insertLostSale({
    branch_id: targetBranchId,
    medicine_id,
    medicine_name,
    requested_quantity,
    notes,
    recorded_by: user.userId,
  });

  await auditLogger.logAudit({
    userId: user.userId,
    action: "LOST_SALE_RECORDED",
    entityType: "lost_sale",
    entityId: lostSaleId,
    details: {
      branch_id: targetBranchId,
      medicine_id,
      medicine_name,
      requested_quantity,
    },
  });

  return {
    lost_sale_id: lostSaleId,
    branch_id: targetBranchId,
    medicine_id,
    medicine_name,
    requested_quantity,
    notes,
    recorded_by: user.userId,
    created_at: new Date().toISOString(),
  };
};

const getLostSales = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return saleRepository.findLostSales({
    ...filters,
    branchId: scopedBranchId,
  });
};

module.exports = {
  getSales,
  recordSale,
  recordReturn,
  recordLostSale,
  getLostSales,
};
