const crypto = require("crypto");
const { unzipSync } = require("fflate");
const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const { resolveScopedBranchId, withTransaction } = require("../../shared/utils/branch-scope");

const HEADER_ALIASES = {
  medicine_name: ["medicine_name", "medicine", "name", "product", "product_name", "اسم الدواء", "الدواء", "الصنف", "اسم الصنف"],
  barcode: ["barcode", "ean", "ean13", "gtin", "code", "الباركود", "باركود", "الكود"],
  batch_number: ["batch_number", "batch", "lot", "lot_number", "رقم التشغيلة", "التشغيلة", "تشغيلة", "الدفعة"],
  expiry_date: ["expiry_date", "expiry", "exp", "expiration", "تاريخ الصلاحية", "الصلاحية", "تاريخ الانتهاء"],
  quantity: ["quantity", "qty", "stock", "opening_stock", "الكمية", "الرصيد", "رصيد اول المدة", "رصيد أول المدة"],
  purchase_price: ["purchase_price", "cost", "unit_cost", "cost_price", "سعر الشراء", "التكلفة", "سعر التكلفة"],
  selling_price: ["selling_price", "price", "public_price", "سعر البيع", "السعر", "سعر الجمهور"],
  unit: ["unit", "uom", "الوحدة", "وحدة"],
  category: ["category", "category_name", "الفئة", "التصنيف"],
  minimum_stock: ["minimum_stock", "min_stock", "reorder_level", "الحد الادنى", "الحد الأدنى"],
  active_ingredient: ["active_ingredient", "generic_name", "المادة الفعالة", "الاسم العلمي"],
};

const VALID_UNITS = new Map([
  ["box", "box"], ["علبة", "box"], ["علبه", "box"],
  ["strip", "strip"], ["شريط", "strip"],
  ["bottle", "bottle"], ["زجاجة", "bottle"], ["زجاجه", "bottle"],
  ["vial", "vial"], ["فيال", "vial"],
  ["ampoule", "ampoule"], ["أمبول", "ampoule"], ["امبول", "ampoule"],
  ["tube", "tube"], ["أنبوبة", "tube"], ["انبوبة", "tube"], ["انبوبه", "tube"],
  ["sachet", "sachet"], ["كيس", "sachet"],
  ["pack", "pack"], ["عبوة", "pack"], ["عبوه", "pack"],
  ["tablet", "tablet"], ["قرص", "tablet"],
  ["capsule", "capsule"], ["كبسولة", "capsule"], ["كبسوله", "capsule"],
  ["piece", "piece"], ["قطعة", "piece"], ["قطعه", "piece"],
  ["unit", "unit"], ["وحدة", "unit"], ["وحده", "unit"],
]);

const normalizeHeader = (raw) =>
  String(raw || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");

const resolveCanonicalHeader = (raw) => {
  const norm = normalizeHeader(raw);
  const normSnake = norm.replace(/\s+/g, "_");
  for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const alias of aliases) {
      const aNorm = normalizeHeader(alias);
      if (norm === aNorm || normSnake === aNorm.replace(/\s+/g, "_")) {
        return canonical;
      }
    }
  }
  return null;
};

const parseCsvRows = (text) => {
  const cleaned = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = cleaned.split(/\r?\n/, 1)[0] || "";
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";

  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.replace(/\r$/, ""));
      if (row.some((c) => String(c).trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.replace(/\r$/, ""));
    if (row.some((c) => String(c).trim() !== "")) rows.push(row);
  }
  return rows;
};

const decodeXmlEntities = (s) =>
  String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

const colLettersToIndex = (letters) => {
  let n = 0;
  for (let i = 0; i < letters.length; i += 1) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return n - 1;
};

const MAX_COMPRESSED_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024; // 20 MB zip-bomb ceiling
const MAX_ZIP_ENTRIES = 100;
const MAX_IMPORT_ROWS = 5000;

const parseXlsxRows = (buffer) => {
  if (buffer.length > MAX_COMPRESSED_BYTES) {
    throw new AppError("Uploaded .xlsx file exceeds maximum allowed size (5 MB).", 400);
  }

  let files;
  let declaredUncompressedTotal = 0;
  let entryCount = 0;
  let zipBombExceeded = null;

  try {
    files = unzipSync(new Uint8Array(buffer), {
      filter(file) {
        entryCount += 1;
        if (entryCount > MAX_ZIP_ENTRIES) {
          zipBombExceeded = "Invalid .xlsx file: archive contains too many entries.";
          return false;
        }
        declaredUncompressedTotal += Number(file.originalSize || 0);
        if (declaredUncompressedTotal > MAX_UNCOMPRESSED_BYTES) {
          zipBombExceeded = "Invalid .xlsx file: uncompressed content exceeds safety limit (20 MB).";
          return false;
        }
        const lowerName = String(file.name || "").toLowerCase();
        return (
          lowerName === "xl/sharedstrings.xml" ||
          /^xl\/worksheets\/sheet\d+\.xml$/.test(lowerName)
        );
      },
    });
  } catch {
    throw new AppError("Invalid .xlsx file: unable to decompress archive.", 400);
  }

  if (zipBombExceeded) {
    throw new AppError(zipBombExceeded, 400);
  }

  let actualUncompressedTotal = 0;
  for (const data of Object.values(files)) {
    actualUncompressedTotal += data.byteLength;
    if (actualUncompressedTotal > MAX_UNCOMPRESSED_BYTES) {
      throw new AppError("Invalid .xlsx file: uncompressed content exceeds safety limit (20 MB).", 400);
    }
  }

  const sharedStrings = [];
  const ssKey = Object.keys(files).find((k) => k.toLowerCase() === "xl/sharedstrings.xml");
  if (ssKey) {
    const ssXml = Buffer.from(files[ssKey]).toString("utf8");
    for (const siMatch of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const parts = [];
      for (const tMatch of siMatch[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
        parts.push(decodeXmlEntities(tMatch[1]));
      }
      sharedStrings.push(parts.join(""));
    }
  }

  const sheetKey = Object.keys(files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort()[0];
  if (!sheetKey) {
    throw new AppError("Invalid .xlsx file: no worksheet found.", 400);
  }
  const sheetXml = Buffer.from(files[sheetKey]).toString("utf8");
  const rows = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const cMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cMatch[1];
      const inner = cMatch[2];
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : cells.length;
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : "";

      let val = "";
      if (cellType === "inlineStr") {
        const tMatch = inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
        val = tMatch ? decodeXmlEntities(tMatch[1]) : "";
      } else {
        const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        if (vMatch) {
          val = cellType === "s" ? (sharedStrings[Number(vMatch[1])] ?? "") : decodeXmlEntities(vMatch[1]);
        }
      }
      while (cells.length < colIdx) cells.push("");
      cells[colIdx] = val;
    }
    if (cells.some((c) => String(c).trim() !== "")) {
      rows.push(cells);
      if (rows.length > MAX_IMPORT_ROWS + 1) {
        throw new AppError(`Maximum ${MAX_IMPORT_ROWS.toLocaleString("en-US")} rows per import batch.`, 400);
      }
    }
  }
  return rows;
};

const parseExpiryDate = (raw) => {
  const s = String(raw ?? "").trim();
  if (!s) return null;

  // Excel serial date (e.g., 46387 -> 2026-12-31)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial >= 25569 && serial <= 80000) {
      const d = new Date((serial - 25569) * 86400 * 1000);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m) {
    const yyyy = Number(m[1]);
    const mm = Number(m[2]);
    const dd = Number(m[3]);
    const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
    if (dt.getUTCFullYear() === yyyy && dt.getUTCMonth() === mm - 1 && dt.getUTCDate() === dd) {
      return `${String(yyyy).padStart(4, "0")}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    }
    return null;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (m) {
    const dd = Number(m[1]);
    const mm = Number(m[2]);
    const yyyy = Number(m[3]);
    const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
    if (dt.getUTCFullYear() === yyyy && dt.getUTCMonth() === mm - 1 && dt.getUTCDate() === dd) {
      return `${String(yyyy).padStart(4, "0")}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    }
    return null;
  }

  return null;
};

const parseSpreadsheetBuffer = (buffer, fileName = "import.csv") => {
  if (!buffer || buffer.length === 0) {
    throw new AppError("Uploaded file is empty.", 400);
  }
  const lower = String(fileName || "").toLowerCase();
  const isZip = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  const rawRows = lower.endsWith(".xlsx") || isZip ? parseXlsxRows(buffer) : parseCsvRows(buffer.toString("utf8"));

  if (rawRows.length < 2) {
    throw new AppError("Spreadsheet must contain a header row and at least one data row.", 400);
  }
  if (rawRows.length > 5001) {
    throw new AppError("Maximum 5,000 rows per import batch.", 400);
  }

  const headerMap = rawRows[0].map((h) => resolveCanonicalHeader(h));
  if (!headerMap.includes("medicine_name") || !headerMap.includes("quantity")) {
    throw new AppError(
      "Missing required columns. Include at least medicine_name (اسم الدواء) and quantity (الكمية).",
      400,
    );
  }

  const objects = [];
  for (let i = 1; i < rawRows.length; i += 1) {
    const r = rawRows[i];
    const obj = { _rowNumber: i + 1 };
    headerMap.forEach((col, idx) => {
      if (col) obj[col] = r[idx] !== undefined ? String(r[idx]).trim() : "";
    });
    objects.push(obj);
  }
  return objects;
};

const validateImportRows = (rawObjects, todayIso = new Date().toISOString().slice(0, 10)) => {
  const validRows = [];
  const errors = [];
  const barcodeToMedicine = new Map();
  const seenBatchKeys = new Set();

  for (const row of rawObjects) {
    const rowNum = row._rowNumber;
    const rowErrors = [];

    const medicineName = String(row.medicine_name || "").trim();
    const barcode = String(row.barcode || "").trim() || null;
    const batchNumber = String(row.batch_number || "").trim();
    const category = String(row.category || "General").trim() || "General";
    const activeIngredient = String(row.active_ingredient || "").trim() || null;
    const rawUnit = String(row.unit || "box").trim().toLowerCase();
    const normalizedUnit = VALID_UNITS.get(rawUnit) || null;

    const qty = Number(row.quantity);
    const purchasePrice = row.purchase_price !== undefined && row.purchase_price !== "" ? Number(row.purchase_price) : 0;
    const sellingPrice = Number(row.selling_price);
    const minStock = row.minimum_stock !== undefined && row.minimum_stock !== "" ? Number(row.minimum_stock) : 10;
    const expiryIso = parseExpiryDate(row.expiry_date);

    if (!medicineName) rowErrors.push({ row: rowNum, field: "medicine_name", reason: "Medicine name is required." });
    if (!batchNumber) rowErrors.push({ row: rowNum, field: "batch_number", reason: "Batch number is required." });
    if (!expiryIso) {
      rowErrors.push({ row: rowNum, field: "expiry_date", reason: "Invalid expiry date (use YYYY-MM-DD or DD/MM/YYYY)." });
    } else if (expiryIso <= todayIso) {
      rowErrors.push({ row: rowNum, field: "expiry_date", reason: `Batch is already expired (${expiryIso} <= ${todayIso}).` });
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      rowErrors.push({ row: rowNum, field: "quantity", reason: "Quantity must be a positive integer (> 0)." });
    }
    if (!Number.isFinite(purchasePrice) || purchasePrice < 0) {
      rowErrors.push({ row: rowNum, field: "purchase_price", reason: "Purchase price cannot be negative." });
    }
    if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
      rowErrors.push({ row: rowNum, field: "selling_price", reason: "Selling price must be greater than 0." });
    }
    if (!normalizedUnit) {
      rowErrors.push({ row: rowNum, field: "unit", reason: `Unsupported unit '${row.unit}'.` });
    }
    if (!Number.isInteger(minStock) || minStock < 0) {
      rowErrors.push({ row: rowNum, field: "minimum_stock", reason: "minimum_stock must be a non-negative integer." });
    }

    // Duplicate barcode check inside the same sheet (two different medicines sharing one barcode)
    if (barcode && medicineName) {
      const prevMed = barcodeToMedicine.get(barcode);
      if (prevMed && prevMed.toLowerCase() !== medicineName.toLowerCase()) {
        rowErrors.push({
          row: rowNum,
          field: "barcode",
          reason: `Duplicate barcode '${barcode}' inside sheet (already assigned to '${prevMed}').`,
        });
      } else {
        barcodeToMedicine.set(barcode, medicineName);
      }
    }

    // Duplicate medicine+batch row inside the same sheet
    if (medicineName && batchNumber) {
      const batchKey = `${(barcode || medicineName).toLowerCase()}::${batchNumber.toLowerCase()}`;
      if (seenBatchKeys.has(batchKey)) {
        rowErrors.push({
          row: rowNum,
          field: "batch_number",
          reason: `Duplicate batch '${batchNumber}' for '${medicineName}' inside the same sheet.`,
        });
      } else {
        seenBatchKeys.add(batchKey);
      }
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
    } else {
      validRows.push({
        row: rowNum,
        medicine_name: medicineName,
        barcode,
        batch_number: batchNumber,
        expiry_date: expiryIso,
        quantity: qty,
        purchase_price: Number(purchasePrice.toFixed(2)),
        selling_price: Number(sellingPrice.toFixed(2)),
        unit: normalizedUnit,
        category,
        minimum_stock: minStock,
        active_ingredient: activeIngredient,
      });
    }
  }

  return { validRows, errors };
};

const checkDuplicateFileHash = async (branchId, fileHash) => {
  try {
    const [rows] = await pool.execute(
      `SELECT import_id, file_name, created_at FROM import_history WHERE branch_id = ? AND file_hash = ? AND status = 'committed' LIMIT 1`,
      [branchId, fileHash],
    );
    return rows[0] || null;
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) return null;
    throw err;
  }
};

const importOpeningStock = async ({ buffer, fileName, branchId, mode = "preview", force = false }, user) => {
  const targetBranchId = resolveScopedBranchId(user, branchId ?? null, { requireBranch: true });
  const normalizedMode = String(mode || "preview").trim().toLowerCase();
  if (!["preview", "commit"].includes(normalizedMode)) {
    throw new AppError("mode must be 'preview' or 'commit'.", 400);
  }

  const fileHash = crypto.createHash("sha256").update(buffer).digest("hex");
  const rawObjects = parseSpreadsheetBuffer(buffer, fileName);
  const { validRows, errors } = validateImportRows(rawObjects);
  const previousImport = await checkDuplicateFileHash(targetBranchId, fileHash);

  if (normalizedMode === "preview") {
    return {
      mode: "preview",
      branch_id: targetBranchId,
      file_name: fileName,
      file_hash: fileHash,
      duplicate_file: Boolean(previousImport),
      previous_import: previousImport || null,
      total_rows: rawObjects.length,
      valid_count: validRows.length,
      error_count: errors.length,
      can_commit: errors.length === 0 && validRows.length > 0,
      valid_rows: validRows.slice(0, 100),
      errors,
    };
  }

  // Commit mode: strictly All-or-Nothing
  if (errors.length > 0) {
    throw new AppError(
      `Import rejected (All-or-Nothing): ${errors.length} validation error(s) found. Fix all errors in preview before committing.`,
      400,
    );
  }
  if (validRows.length === 0) {
    throw new AppError("No valid rows found to import.", 400);
  }
  if (previousImport && !force) {
    throw new AppError(
      `Duplicate file detected: '${previousImport.file_name}' was already imported on ${previousImport.created_at} (Import #${previousImport.import_id}).`,
      409,
    );
  }

  const commitSummary = await withTransaction(pool, async (conn) => {
    let medicinesCreated = 0;
    let batchesUpserted = 0;
    let totalUnitsAdded = 0;

    for (const row of validRows) {
      // 1. Ensure category
      const [catRows] = await conn.execute(
        `SELECT category_id FROM categories WHERE category_name = ? LIMIT 1`,
        [row.category],
      );
      let categoryId = catRows[0]?.category_id;
      if (!categoryId) {
        const [catIns] = await conn.execute(
          `INSERT INTO categories (category_name) VALUES (?)`,
          [row.category],
        );
        categoryId = catIns.insertId;
      }

      // 2. Find or create medicine
      let medId = null;
      if (row.barcode) {
        const [mByBc] = await conn.execute(`SELECT medicine_id FROM medicines WHERE barcode = ? LIMIT 1`, [row.barcode]);
        medId = mByBc[0]?.medicine_id ?? null;
      }
      if (!medId) {
        const [mByName] = await conn.execute(`SELECT medicine_id FROM medicines WHERE medicine_name = ? LIMIT 1`, [row.medicine_name]);
        medId = mByName[0]?.medicine_id ?? null;
      }
      if (!medId) {
        try {
          const [mIns] = await conn.execute(
            `INSERT INTO medicines (medicine_name, generic_name, active_ingredient, barcode, category_id, unit, minimum_stock, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
            [row.medicine_name, row.active_ingredient, row.active_ingredient, row.barcode, categoryId, row.unit, row.minimum_stock],
          );
          medId = mIns.insertId;
        } catch (err) {
          if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
            const [mIns] = await conn.execute(
              `INSERT INTO medicines (medicine_name, generic_name, barcode, category_id, unit, minimum_stock, is_active)
               VALUES (?, ?, ?, ?, ?, ?, TRUE)`,
              [row.medicine_name, row.active_ingredient, row.barcode, categoryId, row.unit, row.minimum_stock],
            );
            medId = mIns.insertId;
          } else {
            throw err;
          }
        }
        medicinesCreated += 1;
      }

      // 3. Find or create batch
      const [bRows] = await conn.execute(
        `SELECT batch_id FROM batches WHERE medicine_id = ? AND batch_number = ? LIMIT 1`,
        [medId, row.batch_number],
      );
      let batchId = bRows[0]?.batch_id;
      if (!batchId) {
        const [bIns] = await conn.execute(
          `INSERT INTO batches (medicine_id, batch_number, expiry_date, purchase_price, selling_price)
           VALUES (?, ?, ?, ?, ?)`,
          [medId, row.batch_number, row.expiry_date, row.purchase_price, row.selling_price],
        );
        batchId = bIns.insertId;
      } else {
        await conn.execute(
          `UPDATE batches SET expiry_date = ?, purchase_price = ?, selling_price = ? WHERE batch_id = ?`,
          [row.expiry_date, row.purchase_price, row.selling_price, batchId],
        );
      }
      batchesUpserted += 1;

      // 4. Upsert inventory quantity
      await conn.execute(
        `INSERT INTO inventory (branch_id, batch_id, quantity, reserved_quantity)
         VALUES (?, ?, ?, 0)
         ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity)`,
        [targetBranchId, batchId, row.quantity],
      );
      totalUnitsAdded += row.quantity;

      // 5. Record OPENING_STOCK in stock_movements
      try {
        await conn.execute(
          `INSERT INTO stock_movements (branch_id, batch_id, movement_type, quantity, reference_type, reference_id, performed_by, notes)
           VALUES (?, ?, 'opening_stock', ?, 'OPENING_STOCK', NULL, ?, ?)`,
          [targetBranchId, batchId, row.quantity, user.userId, `Opening stock import: ${fileName}`],
        );
      } catch (mvErr) {
        if (mvErr?.code === "ER_DATA_TRUNCATED" || mvErr?.errno === 1265 || mvErr?.code === "WARN_DATA_TRUNCATED") {
          await conn.execute(
            `INSERT INTO stock_movements (branch_id, batch_id, movement_type, quantity, reference_type, reference_id, performed_by, notes)
             VALUES (?, ?, 'adjustment', ?, 'OPENING_STOCK', NULL, ?, ?)`,
            [targetBranchId, batchId, row.quantity, user.userId, `Opening stock import: ${fileName}`],
          );
        } else {
          throw mvErr;
        }
      }
    }

    // 6. Save import_history record
    let importId = null;
    try {
      const [impRes] = await conn.execute(
        `INSERT INTO import_history (branch_id, file_name, file_hash, total_rows, valid_rows, error_rows, status, summary_json, imported_by)
         VALUES (?, ?, ?, ?, ?, 0, 'committed', ?, ?)`,
        [
          targetBranchId,
          fileName,
          fileHash,
          rawObjects.length,
          validRows.length,
          JSON.stringify({ medicines_created: medicinesCreated, batches_upserted: batchesUpserted, total_units_added: totalUnitsAdded }),
          user.userId,
        ],
      );
      importId = impRes.insertId;
    } catch (histErr) {
      if (histErr?.code !== "ER_NO_SUCH_TABLE" && histErr?.errno !== 1146) throw histErr;
    }

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "INVENTORY_EXCEL_IMPORTED",
        entityType: "import_history",
        entityId: importId,
        details: {
          branch_id: targetBranchId,
          file_name: fileName,
          rows_committed: validRows.length,
          total_units_added: totalUnitsAdded,
        },
      },
      conn,
    );

    return {
      mode: "commit",
      import_id: importId,
      branch_id: targetBranchId,
      file_name: fileName,
      file_hash: fileHash,
      rows_committed: validRows.length,
      medicines_created: medicinesCreated,
      batches_upserted: batchesUpserted,
      total_units_added: totalUnitsAdded,
    };
  });

  return commitSummary;
};

const getImportHistory = async (branchId, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  try {
    const params = [];
    const where = scopedBranchId ? "WHERE ih.branch_id = ?" : "";
    if (scopedBranchId) params.push(scopedBranchId);
    const [rows] = await pool.execute(
      `SELECT ih.import_id, ih.branch_id, br.branch_name, ih.file_name, ih.total_rows, ih.valid_rows,
              ih.error_rows, ih.status, ih.summary_json, u.full_name AS imported_by_name, ih.created_at
       FROM import_history ih
       INNER JOIN branches br ON br.branch_id = ih.branch_id
       LEFT JOIN users u ON u.user_id = ih.imported_by
       ${where}
       ORDER BY ih.import_id DESC
       LIMIT 50`,
      params,
    );
    return rows;
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) return [];
    throw err;
  }
};

const getCsvTemplate = () =>
  "\uFEFF" +
  [
    "medicine_name,barcode,batch_number,expiry_date,quantity,purchase_price,selling_price,unit,category,minimum_stock,active_ingredient",
    "Panadol Extra 500mg,6221000001001,PAN-2027-A,2027-12-31,50,35.00,48.00,box,Analgesics,20,Paracetamol / Caffeine",
    "Augmentin 1g Tablets,6221000001002,AUG-2027-B,2027-09-30,30,95.00,130.00,box,Antibiotics,15,Amoxicillin / Clavulanic Acid",
  ].join("\r\n");

module.exports = {
  parseSpreadsheetBuffer,
  validateImportRows,
  importOpeningStock,
  getImportHistory,
  getCsvTemplate,
};
