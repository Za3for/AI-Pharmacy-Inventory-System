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
const shiftRepository = require("../shifts/shift.repository");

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
    if (existingReceipt && Object.keys(existingReceipt).length > 0) {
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
    // CRIT-06: Reserve Idempotency-Key atomically inside the transaction to prevent TOCTOU double-deduction
    if (idempotency_key && typeof saleRepository.reserveIdempotentSaleTx === "function") {
      const reserved = await saleRepository.reserveIdempotentSaleTx(conn, {
        idempotency_key,
        branch_id: targetBranchId,
        created_by: user.userId,
      });
      if (reserved.alreadyExists) {
        if (reserved.existing && Object.keys(reserved.existing).length > 0) {
          return { ...reserved.existing, idempotent_replay: true };
        }
        throw new AppError(
          "A sale with this Idempotency-Key is already in progress. Please retry shortly.",
          409,
        );
      }
    }

    const saleId = await saleRepository.createSaleInvoice(conn, {
      branch_id: targetBranchId,
      sold_by: user.userId,
      total_amount: 0,
      notes: notes ?? null,
      idempotency_key,
      payment_method,
      cash_amount: cash_amount ?? 0,
      card_amount,
      insurance_copay,
      insurance_claim,
      sales_channel,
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

    // HIGH-02, CRIT-04 & HIGH-05: Reconcile and enforce exact payment totals against server-computed grandTotal
    let resolvedCash = cash_amount !== undefined ? Number(cash_amount) : 0;
    let resolvedCard = Number(card_amount || 0);
    let resolvedCopay = Number(insurance_copay || 0);
    const resolvedClaim = Number(insurance_claim || 0);

    if (resolvedClaim > grandTotal + 0.01) {
      throw new AppError(
        `insurance_claim (${resolvedClaim}) cannot exceed sale total (${grandTotal}).`,
        400,
      );
    }

    if (payment_method === "cash") {
      if (cash_amount === undefined) {
        resolvedCash = grandTotal;
      } else if (Math.abs(resolvedCash - grandTotal) > 0.01) {
        throw new AppError(
          `Cash payment amount (${resolvedCash}) must equal sale total (${grandTotal}).`,
          400,
        );
      }
      if (resolvedCard > 0.01 || resolvedCopay > 0.01 || resolvedClaim > 0.01) {
        throw new AppError("Use payment_method='split' when combining multiple payment tenders.", 400);
      }
    } else if (payment_method === "card") {
      if (resolvedCard === 0 && cash_amount === undefined) {
        resolvedCard = grandTotal;
      } else if (Math.abs(resolvedCard - grandTotal) > 0.01) {
        throw new AppError(
          `Card payment amount (${resolvedCard}) must equal sale total (${grandTotal}).`,
          400,
        );
      }
      if (resolvedCash > 0.01 || resolvedCopay > 0.01 || resolvedClaim > 0.01) {
        throw new AppError("Use payment_method='split' when combining multiple payment tenders.", 400);
      }
    } else if (payment_method === "insurance") {
      if (resolvedCopay === 0 && resolvedCash === 0 && resolvedCard === 0 && resolvedClaim < grandTotal - 0.01) {
        resolvedCopay = Number((grandTotal - resolvedClaim).toFixed(2));
      }
      const insSum = Number((resolvedCash + resolvedCard + resolvedCopay + resolvedClaim).toFixed(2));
      if (Math.abs(insSum - grandTotal) > 0.01) {
        throw new AppError(
          `Insurance payment total (${insSum}) must equal sale total (${grandTotal}).`,
          400,
        );
      }
    } else if (payment_method === "delivery" || sales_channel === "DELIVERY") {
      const codCheck = cash_amount !== undefined ? Number(cash_amount) : grandTotal;
      if (codCheck <= 0 || codCheck > grandTotal + 0.01) {
        throw new AppError(
          `Delivery COD amount (${codCheck}) must be greater than 0 and cannot exceed sale total (${grandTotal}).`,
          400,
        );
      }
    } else {
      const splitSum = Number((resolvedCash + resolvedCard + resolvedCopay + resolvedClaim).toFixed(2));
      if (Math.abs(splitSum - grandTotal) > 0.01) {
        throw new AppError(
          `Split payment sum (${splitSum}) must equal sale total (${grandTotal}).`,
          400,
        );
      }
    }

    await saleRepository.updateSaleInvoiceTotal(conn, saleId, grandTotal, {
      cash_amount: resolvedCash,
      card_amount: resolvedCard,
      insurance_copay: resolvedCopay,
      insurance_claim: resolvedClaim,
    });

    // CRIT-05: Record actual cash collected in drawer (cash + cash copay, NEVER card/claim/delivery COD) into cash_ledger
    const drawerCashIn =
      payment_method === "delivery" || sales_channel === "DELIVERY"
        ? 0
        : Number((resolvedCash + (payment_method === "insurance" ? resolvedCopay : 0)).toFixed(2));
    if (drawerCashIn > 0 && typeof shiftRepository.recordShiftCashMovementIfOpenTx === "function") {
      await shiftRepository.recordShiftCashMovementIfOpenTx(conn, {
        branch_id: targetBranchId,
        user_id: user.userId,
        entry_type: "sale_cash",
        amount: drawerCashIn,
        reference_type: "sale",
        reference_id: saleId,
        notes: `Sale #${saleId || ""} (${payment_method})`.trim(),
      });
    }

    // M8.1: Enqueue async ETA e-Receipt (UUID + QR) without blocking POS
    const etaReceipt = await complianceRepository.enqueueEtaReceiptTx(conn, {
      branch_id: targetBranchId,
      sale_id: saleId,
      receipt_type: "SALE",
      total_amount: grandTotal,
    });

    // M8.1: Auto-create Insurance Claim (AR) or Delivery Rider Custody when applicable
    let claimId = null;
    if (Number(resolvedClaim || 0) > 0) {
      claimId = await complianceRepository.createInsuranceClaimTx(conn, {
        branch_id: targetBranchId,
        sale_id: saleId,
        insurer_name,
        policy_number,
        copay_amount: resolvedCopay,
        claim_amount: resolvedClaim,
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

    const refundAmount = Number((quantity * Number(batch.selling_price)).toFixed(2));

    // MED-01 & MED-03: Enqueue ETA CREDIT_NOTE for customer return (sale_id is NULL since movementId is not a sales.sale_id)
    const etaCreditNote = await complianceRepository.enqueueEtaReceiptTx(conn, {
      branch_id: targetBranchId,
      sale_id: null,
      receipt_type: "CREDIT_NOTE",
      total_amount: refundAmount,
    });

    // CRIT-05: Record cash refund in open shift's cash_ledger
    if (refundAmount > 0 && typeof shiftRepository.recordShiftCashMovementIfOpenTx === "function") {
      await shiftRepository.recordShiftCashMovementIfOpenTx(conn, {
        branch_id: targetBranchId,
        user_id: user.userId,
        entry_type: "return_cash",
        amount: refundAmount,
        reference_type: "sale_return",
        reference_id: movementId,
        notes: notes ?? "Customer cash refund",
      });
    }

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "SALE_RETURN_RECORDED",
        entityType: "sale_return",
        entityId: movementId,
        details: {
          branch_id: targetBranchId,
          batch_id,
          quantity,
          quarantine_location_id: quarantineLocationId,
          eta_credit_note_uuid: etaCreditNote.receipt_uuid,
        },
      },
      conn,
    );

    return {
      movement_id: movementId,
      branch_id: targetBranchId,
      batch_id,
      quantity,
      quarantine_location_id: quarantineLocationId,
      refund_amount: refundAmount,
      eta_uuid: etaCreditNote.receipt_uuid,
      qr_payload: etaCreditNote.qr_payload,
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
