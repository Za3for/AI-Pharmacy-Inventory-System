require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const pool = require("../src/config/db");

/**
 * Computes a mathematically valid 13-digit GS1 EAN-13 barcode from a 12-digit prefix.
 */
function toValidEan13(prefix12) {
  const digits = String(prefix12).replace(/\D/g, "").slice(0, 12).padEnd(12, "0");
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${digits}${check}`;
}

const DOLIPRANE_VARIANTS = [
  {
    medicine_name: "Doliprane 1000mg Tablets",
    generic_name: "Paracetamol 1000mg",
    manufacturer: "Sanofi Egypt",
    barcode: "6224003298064", // Verified real Sanofi Egypt EAN-13
    unit: "box",
    minimum_stock: 25,
    batch_number: "DOL1000-2026A",
    expiry_date: "2028-06-30",
    purchase_price: 27.0,
    selling_price: 36.0,
    qty_per_branch: 60,
  },
  {
    medicine_name: "Doliprane 500mg Tablets",
    generic_name: "Paracetamol 500mg",
    manufacturer: "Sanofi Egypt",
    barcode: toValidEan13("622400329807"), // 6224003298071
    unit: "box",
    minimum_stock: 25,
    batch_number: "DOL500-2026A",
    expiry_date: "2028-06-30",
    purchase_price: 18.0,
    selling_price: 24.0,
    qty_per_branch: 55,
  },
  {
    medicine_name: "Doliprane 1000mg Effervescent",
    generic_name: "Paracetamol 1000mg Effervescent",
    manufacturer: "Sanofi Egypt",
    barcode: toValidEan13("622400329808"), // 6224003298088
    unit: "tube",
    minimum_stock: 15,
    batch_number: "DOLEFF-2026A",
    expiry_date: "2028-04-30",
    purchase_price: 34.0,
    selling_price: 45.0,
    qty_per_branch: 35,
  },
  {
    medicine_name: "Doliprane 2.4% Pediatric Suspension",
    generic_name: "Paracetamol 120mg/5ml",
    manufacturer: "Sanofi Egypt",
    barcode: toValidEan13("622400329809"), // 6224003298095
    unit: "bottle",
    minimum_stock: 20,
    batch_number: "DOLSYR-2026A",
    expiry_date: "2027-12-31",
    purchase_price: 24.0,
    selling_price: 32.0,
    qty_per_branch: 45,
  },
  {
    medicine_name: "Doliprane 100mg Infant Suppositories",
    generic_name: "Paracetamol 100mg Suppository",
    manufacturer: "Sanofi Egypt",
    barcode: toValidEan13("622400329810"), // 6224003298101
    unit: "box",
    minimum_stock: 15,
    batch_number: "DOLSUP100-2026A",
    expiry_date: "2028-03-31",
    purchase_price: 19.5,
    selling_price: 26.0,
    qty_per_branch: 30,
  },
  {
    medicine_name: "Doliprane 300mg Child Suppositories",
    generic_name: "Paracetamol 300mg Suppository",
    manufacturer: "Sanofi Egypt",
    barcode: toValidEan13("622400329811"), // 6224003298118
    unit: "box",
    minimum_stock: 15,
    batch_number: "DOLSUP300-2026A",
    expiry_date: "2028-03-31",
    purchase_price: 22.5,
    selling_price: 30.0,
    qty_per_branch: 30,
  },
];

async function run() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Find Analgesics category ID
    const [cats] = await conn.execute(
      `SELECT category_id FROM categories WHERE LOWER(category_name) LIKE '%analgesic%' LIMIT 1`,
    );
    const analgesicCategoryId = cats[0]?.category_id || 2;

    // 2. Free barcode 6224003298064 if previously assigned to Amaryl or another medicine
    const [conflict] = await conn.execute(
      `SELECT medicine_id, medicine_name FROM medicines WHERE barcode = ? AND LOWER(medicine_name) NOT LIKE '%doliprane%'`,
      ["6224003298064"],
    );
    for (const row of conflict) {
      const replacementBarcode = toValidEan13(`62230010${String(row.medicine_id).padStart(4, "0")}`);
      await conn.execute(`UPDATE medicines SET barcode = ? WHERE medicine_id = ?`, [
        replacementBarcode,
        row.medicine_id,
      ]);
      console.log(`Updated ${row.medicine_name} (#${row.medicine_id}) barcode -> ${replacementBarcode}`);
    }

    // 3. Ensure ALL existing medicines have valid 13-digit GS1 Egypt EAN-13 barcodes
    const [allMeds] = await conn.execute(
      `SELECT medicine_id, medicine_name, barcode FROM medicines ORDER BY medicine_id`,
    );
    let updatedExisting = 0;
    for (const m of allMeds) {
      const cur = String(m.barcode || "").trim();
      const isPlaceholderOrInvalid =
        !cur || cur.length !== 13 || !/^\d{13}$/.test(cur) || cur.startsWith("6221000000");
      if (isPlaceholderOrInvalid) {
        const realStyleEan13 = toValidEan13(`62230010${String(m.medicine_id).padStart(4, "0")}`);
        await conn.execute(`UPDATE medicines SET barcode = ? WHERE medicine_id = ?`, [
          realStyleEan13,
          m.medicine_id,
        ]);
        updatedExisting += 1;
      }
    }
    console.log(`Assigned valid GS1 Egypt EAN-13 barcodes to ${updatedExisting} existing medicines.`);

    // 4. Get active branches
    const [branches] = await conn.execute(
      `SELECT branch_id, branch_name FROM branches WHERE is_active = TRUE ORDER BY branch_id`,
    );

    // 5. Upsert all 6 Doliprane variants + active batches + branch inventory
    const seededDoliprane = [];
    for (const d of DOLIPRANE_VARIANTS) {
      const [existing] = await conn.execute(
        `SELECT medicine_id FROM medicines WHERE barcode = ? OR LOWER(medicine_name) = LOWER(?) LIMIT 1`,
        [d.barcode, d.medicine_name],
      );
      let medicineId;
      if (existing.length > 0) {
        medicineId = existing[0].medicine_id;
        await conn.execute(
          `UPDATE medicines
           SET medicine_name = ?, generic_name = ?, manufacturer = ?, barcode = ?, category_id = ?, unit = ?, minimum_stock = ?, is_active = TRUE
           WHERE medicine_id = ?`,
          [
            d.medicine_name,
            d.generic_name,
            d.manufacturer,
            d.barcode,
            analgesicCategoryId,
            d.unit,
            d.minimum_stock,
            medicineId,
          ],
        );
      } else {
        const [ins] = await conn.execute(
          `INSERT INTO medicines (category_id, medicine_name, generic_name, barcode, manufacturer, unit, minimum_stock, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
          [
            analgesicCategoryId,
            d.medicine_name,
            d.generic_name,
            d.barcode,
            d.manufacturer,
            d.unit,
            d.minimum_stock,
          ],
        );
        medicineId = ins.insertId;
      }

      // Ensure active batch exists
      const [existingBatch] = await conn.execute(
        `SELECT batch_id FROM batches WHERE medicine_id = ? AND batch_number = ? LIMIT 1`,
        [medicineId, d.batch_number],
      );
      let batchId;
      if (existingBatch.length > 0) {
        batchId = existingBatch[0].batch_id;
      } else {
        const [insBatch] = await conn.execute(
          `INSERT INTO batches (medicine_id, batch_number, expiry_date, purchase_price, selling_price)
           VALUES (?, ?, ?, ?, ?)`,
          [medicineId, d.batch_number, d.expiry_date, d.purchase_price, d.selling_price],
        );
        batchId = insBatch.insertId;
      }

      // Stock every active branch
      for (const b of branches) {
        await conn.execute(
          `INSERT INTO inventory (branch_id, batch_id, quantity, reserved_quantity)
           VALUES (?, ?, ?, 0)
           ON DUPLICATE KEY UPDATE quantity = GREATEST(quantity, VALUES(quantity))`,
          [b.branch_id, batchId, d.qty_per_branch],
        );
      }

      seededDoliprane.push({
        medicine_id: medicineId,
        medicine_name: d.medicine_name,
        barcode: d.barcode,
        batch_number: d.batch_number,
        selling_price: d.selling_price,
      });
    }

    await conn.commit();
    console.log("Seeded Doliprane variants:", JSON.stringify(seededDoliprane, null, 2));
  } catch (err) {
    await conn.rollback();
    console.error("Seeding failed:", err);
    process.exitCode = 1;
  } finally {
    conn.release();
    await pool.end();
  }
}

run();
