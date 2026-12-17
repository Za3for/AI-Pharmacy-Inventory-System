const crypto = require("crypto");
const pool = require("../config/db");

const assertDemoSeedAllowed = (envObj = process.env) => {
  const nodeEnv = String(envObj.NODE_ENV || "").trim().toLowerCase();
  if (nodeEnv === "production") {
    throw new Error("BLOCKED: Random demo seeding is strictly prohibited when NODE_ENV=production.");
  }
  if (String(envObj.ALLOW_DEMO_SEED || "").trim().toLowerCase() !== "true") {
    throw new Error("BLOCKED: Set ALLOW_DEMO_SEED=true explicitly to run random demo seeding in non-production.");
  }
};

const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const daysAgoDate = (daysAgo) => {
  const d = new Date(Date.now() - daysAgo * 86400000);
  d.setHours(randInt(8, 22), randInt(0, 59), randInt(0, 59), 0);
  return d;
};
const futureOrPastDateStr = (offsetDays) => {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
};

async function run() {
  const conn = await pool.getConnection();
  try {
    console.log("Starting realistic random seed...");

    // 1. Extra Suppliers
    const extraSuppliers = [
      ["PharmaOverseas Egypt", "Khaled El-Masry", "+20-2-2690-5500", "orders@pharmaoverseas.demo.local", "Nasr City Free Zone, Cairo"],
      ["Al-Ahram Medical Trading", "Dina Fouad", "+20-3-5440-6600", "sales@ahrammed.demo.local", "Smouha Logistics Park, Alexandria"],
    ];
    for (const [name, contact, phone, email, address] of extraSuppliers) {
      const [exists] = await conn.query("SELECT supplier_id FROM suppliers WHERE supplier_name = ?", [name]);
      if (exists.length === 0) {
        await conn.query(
          "INSERT INTO suppliers (supplier_name, contact_person, phone, email, address, is_active) VALUES (?, ?, ?, ?, ?, TRUE)",
          [name, contact, phone, email, address]
        );
      }
    }

    // 2. Extra Medicines (10 additional realistic medicines)
    const extraMedicines = [
      [1, "Flagyl 500mg Tablets", "Metronidazole", "6221000000318", "Sanofi", "box", 25, false, 2],
      [2, "Ketolac 10mg Tablets", "Ketorolac", "6221000000325", "Amriya", "box", 20, false, 2],
      [3, "Plendil 5mg Tablets", "Felodipine", "6221000000332", "AstraZeneca", "box", 18, false, 3],
      [4, "Amaryl 2mg Tablets", "Glimepiride", "6221000000349", "Sanofi", "box", 25, false, 3],
      [5, "Claritin 10mg Tablets", "Loratadine", "6221000000356", "Bayer", "box", 30, false, 1],
      [6, "Gaviscon Advance Liquid", "Sodium Alginate", "6221000000363", "Reckitt", "bottle", 20, false, 1],
      [7, "Neuroton Tablets", "Vitamin B1+B6+B12", "6221000000370", "Amoun", "box", 30, false, 1],
      [1, "Dalacin C 300mg Capsules", "Clindamycin", "6221000000387", "Pfizer", "box", 15, false, 3],
      [3, "Crestor 10mg Tablets", "Rosuvastatin", "6221000000394", "AstraZeneca", "box", 22, false, 2],
      [5, "Nasonex Nasal Spray", "Mometasone Furoate", "6221000000400", "MSD", "spray", 15, false, 2],
    ];
    for (const m of extraMedicines) {
      await conn.query(
        `INSERT IGNORE INTO medicines
         (category_id, medicine_name, generic_name, barcode, manufacturer, unit, minimum_stock, is_controlled, criticality, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
        m
      );
    }

    // 3. Extra Staff Users across all branches
    const demoHash = "$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW";
    const extraUsers = [
      [3, 2, "Hossam El-Din (Zamalek Manager)", "manager.zamalek@pharmacy.local", "active"],
      [4, 2, "Mona Tarek (Alex Manager)", "manager.alex@pharmacy.local", "active"],
      [5, 2, "Karim Nabil (Giza Manager)", "manager.giza@pharmacy.local", "active"],
      [2, 3, "Aya Mostafa (Maadi Pharmacist)", "pharm.maadi@pharmacy.local", "active"],
      [5, 4, "Mostafa Adel (Giza Staff)", "staff.giza@pharmacy.local", "active"],
      [4, 4, "Laila Samir (Alex Staff Pending)", "staff.alex.pending@pharmacy.local", "pending"],
    ];
    for (const [branchId, roleId, fullName, email, status] of extraUsers) {
      await conn.query(
        `INSERT IGNORE INTO users (branch_id, role_id, full_name, email, password_hash, account_status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [branchId, roleId, fullName, email, demoHash, status]
      );
    }

    const [branches] = await conn.query("SELECT branch_id, branch_name FROM branches WHERE is_active = TRUE ORDER BY branch_id");
    const [medicines] = await conn.query("SELECT medicine_id, medicine_name, minimum_stock FROM medicines WHERE is_active = TRUE ORDER BY medicine_id");
    const [suppliers] = await conn.query("SELECT supplier_id, supplier_name FROM suppliers WHERE is_active = TRUE");
    const [users] = await conn.query("SELECT user_id, branch_id, role_id FROM users WHERE account_status = 'active'");

    const adminOrAnyUser = users[0]?.user_id || 1;

    // 4. Ensure every medicine has multiple realistic batches & inventory across all branches
    for (const med of medicines) {
      const baseCost = randInt(25, 160);
      const sellPrice = Math.round(baseCost * 1.32);

      // Primary healthy batch
      const mainBatchCode = `B${med.medicine_id}-2027-A`;
      await conn.query(
        `INSERT IGNORE INTO batches (medicine_id, batch_number, expiry_date, purchase_price, selling_price)
         VALUES (?, ?, ?, ?, ?)`,
        [med.medicine_id, mainBatchCode, futureOrPastDateStr(randInt(240, 620)), baseCost, sellPrice]
      );

      // Secondary batch (some near expiry for AI monitoring realism)
      const secBatchCode = `B${med.medicine_id}-2026-B`;
      const isNearExpiry = med.medicine_id % 5 === 0;
      await conn.query(
        `INSERT IGNORE INTO batches (medicine_id, batch_number, expiry_date, purchase_price, selling_price)
         VALUES (?, ?, ?, ?, ?)`,
        [
          med.medicine_id,
          secBatchCode,
          futureOrPastDateStr(isNearExpiry ? randInt(12, 38) : randInt(120, 320)),
          Math.max(10, baseCost - 3),
          sellPrice,
        ]
      );

      const [medBatches] = await conn.query(
        "SELECT batch_id FROM batches WHERE medicine_id = ? ORDER BY expiry_date DESC",
        [med.medicine_id]
      );

      for (const b of branches) {
        const primaryBatch = medBatches[0];
        if (!primaryBatch) continue;

        // Main branch gets higher surplus; others get varied realistic stock (including occasional shortages)
        const isMain = b.branch_id === 1;
        const isLow = !isMain && (med.medicine_id + b.branch_id) % 6 === 0;
        const qty = isMain
          ? randInt(Math.max(55, med.minimum_stock * 2), Math.max(130, med.minimum_stock * 4))
          : isLow
            ? randInt(2, Math.max(5, Math.floor(med.minimum_stock * 0.4)))
            : randInt(Math.max(15, med.minimum_stock), Math.max(45, med.minimum_stock * 2));

        await conn.query(
          `INSERT INTO inventory (branch_id, batch_id, quantity, reserved_quantity)
           VALUES (?, ?, ?, 0)
           ON DUPLICATE KEY UPDATE quantity = GREATEST(quantity, VALUES(quantity))`,
          [b.branch_id, primaryBatch.batch_id, qty]
        );

        if (medBatches[1] && (isMain || b.branch_id % 2 === 0)) {
          const secQty = randInt(6, 28);
          await conn.query(
            `INSERT IGNORE INTO inventory (branch_id, batch_id, quantity, reserved_quantity)
             VALUES (?, ?, ?, 0)`,
            [b.branch_id, medBatches[1].batch_id, secQty]
          );
        }
      }
    }

    // 5. Generate 220 Realistic Sales Invoices over the last 60 days
    const [allInv] = await conn.query(
      `SELECT i.branch_id, i.batch_id, i.quantity, b.selling_price
       FROM inventory i
       JOIN batches b ON b.batch_id = i.batch_id
       WHERE i.quantity >= 5 AND b.expiry_date > CURDATE()`
    );

    const invByBranch = new Map();
    for (const row of allInv) {
      if (!invByBranch.has(row.branch_id)) invByBranch.set(row.branch_id, []);
      invByBranch.get(row.branch_id).push(row);
    }

    const salesCountTarget = 220;
    let salesCreated = 0;
    const paymentNotes = ["Cash POS sale", "Card POS sale", "Insurance copay sale", "Walk-in prescription"];

    for (let i = 0; i < salesCountTarget; i++) {
      const branch = pick(branches);
      const branchItems = invByBranch.get(branch.branch_id) || allInv;
      if (branchItems.length === 0) continue;

      const branchUsers = users.filter((u) => u.branch_id === branch.branch_id);
      const sellerId = (branchUsers.length ? pick(branchUsers) : pick(users))?.user_id || adminOrAnyUser;
      const createdAt = daysAgoDate(randInt(0, 59));

      const lineCount = randInt(1, 3);
      const chosenBatches = new Set();
      let totalAmount = 0;
      const lines = [];

      for (let k = 0; k < lineCount; k++) {
        const item = pick(branchItems);
        if (chosenBatches.has(item.batch_id)) continue;
        chosenBatches.add(item.batch_id);
        const qty = randInt(1, 4);
        const unitPrice = Number(item.selling_price || 50);
        const lineTotal = Number((qty * unitPrice).toFixed(2));
        totalAmount += lineTotal;
        lines.push({ batchId: item.batch_id, qty, unitPrice, lineTotal });
      }
      if (lines.length === 0) continue;

      const [saleRes] = await conn.query(
        "INSERT INTO sales (branch_id, sold_by, total_amount, notes, created_at) VALUES (?, ?, ?, ?, ?)",
        [branch.branch_id, sellerId, totalAmount.toFixed(2), pick(paymentNotes), createdAt]
      );
      const saleId = saleRes.insertId;

      for (const l of lines) {
        await conn.query(
          "INSERT INTO sale_items (sale_id, batch_id, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?)",
          [saleId, l.batchId, l.qty, l.unitPrice, l.lineTotal]
        );
        await conn.query(
          `INSERT INTO stock_movements (branch_id, batch_id, movement_type, quantity, reference_type, reference_id, performed_by, notes, created_at)
           VALUES (?, ?, 'sale', ?, 'sale', ?, ?, 'Seeded POS sale', ?)`,
          [branch.branch_id, l.batchId, l.qty, saleId, sellerId, createdAt]
        );
      }
      salesCreated++;
    }

    // 6. Generate 16 Realistic Inter-Branch Transfers
    const transferStatuses = ["completed", "completed", "in_transit", "approved", "pending", "rejected"];
    let transfersCreated = 0;
    for (let i = 0; i < 16; i++) {
      const src = branches[0];
      const dst = pick(branches.slice(1));
      if (!src || !dst || src.branch_id === dst.branch_id) continue;

      const status = pick(transferStatuses);
      const reqAt = daysAgoDate(randInt(1, 28));
      const appAt = ["completed", "in_transit", "approved"].includes(status) ? new Date(reqAt.getTime() + 3600000 * 2) : null;
      const compAt = status === "completed" ? new Date(reqAt.getTime() + 3600000 * 18) : null;

      const [tRes] = await conn.query(
        `INSERT INTO transfers
         (source_branch_id, destination_branch_id, requested_by, approved_by, status, notes, requested_at, approved_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          src.branch_id,
          dst.branch_id,
          adminOrAnyUser,
          appAt ? adminOrAnyUser : null,
          status,
          `Routine stock rebalancing (${src.branch_name} -> ${dst.branch_name})`,
          reqAt,
          appAt,
          compAt,
        ]
      );

      const srcItems = invByBranch.get(src.branch_id) || allInv;
      const pickedItem = pick(srcItems);
      if (pickedItem) {
        await conn.query(
          "INSERT INTO transfer_items (transfer_id, batch_id, quantity) VALUES (?, ?, ?)",
          [tRes.insertId, pickedItem.batch_id, randInt(8, 25)]
        );
      }
      transfersCreated++;
    }

    // 7. Generate 12 Realistic Supplier Purchase Orders
    const purchaseStatuses = ["received", "received", "ordered", "approved", "pending"];
    let purchasesCreated = 0;
    for (let i = 0; i < 12; i++) {
      const branch = pick(branches);
      const supplier = pick(suppliers);
      const status = pick(purchaseStatuses);
      const createdAt = daysAgoDate(randInt(1, 30));
      const appAt = status !== "pending" ? new Date(createdAt.getTime() + 3600000 * 3) : null;

      const lineCount = randInt(2, 4);
      const pickedMeds = [];
      let total = 0;
      for (let k = 0; k < lineCount; k++) {
        const m = pick(medicines);
        if (pickedMeds.some((x) => x.medicine_id === m.medicine_id)) continue;
        const qty = randInt(15, 60);
        const cost = randInt(30, 145);
        total += qty * cost;
        pickedMeds.push({ medicine_id: m.medicine_id, qty, cost });
      }

      const [pRes] = await conn.query(
        `INSERT INTO purchases
         (branch_id, supplier_id, requested_by, approved_by, status, total_amount, notes, created_at, approved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          branch.branch_id,
          supplier.supplier_id,
          adminOrAnyUser,
          appAt ? adminOrAnyUser : null,
          status,
          total.toFixed(2),
          `Supplier replenishment PO from ${supplier.supplier_name}`,
          createdAt,
          appAt,
        ]
      );

      for (const pm of pickedMeds) {
        await conn.query(
          `INSERT INTO purchase_items (purchase_id, medicine_id, quantity, received_quantity, unit_cost)
           VALUES (?, ?, ?, ?, ?)`,
          [pRes.insertId, pm.medicine_id, pm.qty, status === "received" ? pm.qty : 0, pm.cost]
        );
      }
      purchasesCreated++;
    }

    // 8. Generate 8 Realistic Pending/Executed AI Recommendations with non-zero daily demand
    let recsCreated = 0;
    for (let i = 0; i < 8; i++) {
      const dst = pick(branches.slice(1));
      const src = branches[0];
      const med = pick(medicines);
      if (!dst || !src || !med) continue;

      const isTransfer = i % 4 !== 3;
      const curStock = randInt(2, 10);
      const targetStock = Math.max(med.minimum_stock + 10, 28);
      const recQty = Math.max(8, targetStock - curStock);
      const dailyDemand = Number((randInt(14, 52) / 10).toFixed(1));
      const srcQty = randInt(60, 145);
      const safeExcess = Math.max(recQty + 10, srcQty - 35);
      const status = i < 5 ? "pending" : i < 7 ? "executed" : "rejected";

      const reason = isTransfer
        ? `${src.branch_name} → ${dst.branch_name} • Target ${targetStock} units vs ${curStock} on hand; ${src.branch_name} holds ${srcQty} units (safe transferable excess: ${safeExcess}).`
        : `${dst.branch_name} holds ${curStock} units vs target ${targetStock} units; no branch holds enough safe transferable excess, so external supplier purchase is required.`;

      const [rRes] = await conn.query(
        `INSERT INTO ai_recommendations
         (recommendation_type, target_branch_id, source_branch_id, medicine_id, recommended_quantity,
          estimated_daily_demand, current_stock_snapshot, confidence_score, reason, validation_notes, agent_name, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Agent 3 - Validation', ?)`,
        [
          isTransfer ? "transfer" : "purchase",
          dst.branch_id,
          isTransfer ? src.branch_id : null,
          med.medicine_id,
          recQty,
          dailyDemand,
          curStock,
          (randInt(86, 97) / 100).toFixed(2),
          reason,
          "Validated by AI Validation Agent (read-only): safety stock & expiry verified.",
          status,
        ]
      );

      if (status === "pending") {
        await conn.query(
          `INSERT INTO notifications (branch_id, role_name, title, message, entity_type, entity_id, is_read)
           VALUES (?, 'admin', ?, ?, 'ai_recommendation', ?, FALSE)`,
          [
            dst.branch_id,
            isTransfer ? "New AI Transfer Recommendation" : "New AI Purchase Recommendation",
            `${med.medicine_name}: recommended ${isTransfer ? "transfer" : "purchase"} of ${recQty} units for ${dst.branch_name}.`,
            rRes.insertId,
          ]
        );
      }
      recsCreated++;
    }

    // 9. Hash-chained Audit Logs
    const [lastAudit] = await conn.query("SELECT entry_hash FROM audit_logs ORDER BY log_id DESC LIMIT 1");
    let prevHash = lastAudit[0]?.entry_hash || "0".repeat(64);
    const auditActions = [
      ["CREATE_SALE", "sale"],
      ["APPROVE_TRANSFER", "transfer"],
      ["RECEIVE_PURCHASE", "purchase"],
      ["APPROVE_RECOMMENDATION", "ai_recommendation"],
      ["RUN_AI_AUDIT", "ai_audit"],
    ];
    for (let i = 0; i < 15; i++) {
      const [action, entityType] = pick(auditActions);
      const entityId = randInt(1, 50);
      const details = JSON.stringify({ seeded: true, note: `Automated realistic ${action} log` });
      const entryHash = crypto
        .createHash("sha256")
        .update(`${prevHash}|${adminOrAnyUser}|${action}|${entityType}|${entityId}|${details}`)
        .digest("hex");
      await conn.query(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, prev_hash, entry_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [adminOrAnyUser, action, entityType, entityId, details, prevHash, entryHash, daysAgoDate(randInt(0, 20))]
      );
      prevHash = entryHash;
    }

    console.log(
      `Seed complete! Added/ensured: ${medicines.length} medicines, ${branches.length} branches, ${salesCreated} sales, ${transfersCreated} transfers, ${purchasesCreated} purchases, ${recsCreated} AI recommendations, 15 audit logs.`
    );
  } finally {
    conn.release();
    await pool.end();
  }
}

if (require.main === module) {
  try {
    assertDemoSeedAllowed();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  run().catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
}

module.exports = { assertDemoSeedAllowed, run };
