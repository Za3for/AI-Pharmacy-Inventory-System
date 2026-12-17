const test = require("node:test");
const assert = require("node:assert/strict");
const { zipSync, strToU8 } = require("fflate");

const pool = require("../../src/config/db");
const auditLogger = require("../../src/shared/utils/audit-logger");
const importService = require("../../src/features/inventory/inventory-import.service");
const pilotKpisService = require("../../src/features/reports/pilot-kpis.service");

const futureDate = (daysAhead = 365) => {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
};

const pastDate = (daysAgo = 30) => {
  const d = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
};

const buildMinimalXlsxBuffer = (rows) => {
  const colLetter = (idx) => String.fromCharCode(65 + idx);
  const sheetRowsXml = rows
    .map((row, rIdx) => {
      const cells = row
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          const escaped = String(val)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
          return `<c r="${ref}" t="inlineStr"><is><t>${escaped}</t></is></c>`;
        })
        .join("");
      return `<row r="${rIdx + 1}">${cells}</row>`;
    })
    .join("");

  const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${sheetRowsXml}</sheetData>
</worksheet>`;

  const zipped = zipSync({
    "xl/worksheets/sheet1.xml": strToU8(sheetXml),
  });
  return Buffer.from(zipped);
};

test("Task 4: UTF-8 BOM + Arabic headers CSV parses cleanly in preview mode without DB writes", async () => {
  const origExecute = pool.execute;
  const origGetConnection = pool.getConnection;
  let transactionStarted = false;

  pool.execute = async (sql) => {
    if (String(sql).includes("FROM import_history")) {
      return [[]];
    }
    throw new Error(`Unexpected DB write in preview mode: ${sql}`);
  };
  pool.getConnection = async () => {
    transactionStarted = true;
    throw new Error("getConnection must NOT be called in preview mode");
  };

  try {
    const exp1 = futureDate(400);
    const exp2 = futureDate(500);
    const csvWithBom =
      "\uFEFFاسم الدواء,الباركود,رقم التشغيلة,تاريخ الصلاحية,الكمية,سعر الشراء,سعر البيع,الوحدة,الفئة\n" +
      `Panadol Extra,6221001001001,B-101,${exp1},50,45.5,60,علبة,مسكنات\n` +
      `Augmentin 1g,6221001002002,B-202,${exp2},20,90,115,شريط,مضادات حيوية\n`;

    const res = await importService.importOpeningStock(
      {
        buffer: Buffer.from(csvWithBom, "utf8"),
        fileName: "arabic_opening_stock.csv",
        branchId: 1,
        mode: "preview",
      },
      { userId: 1, roleName: "admin", branchId: null },
    );

    assert.equal(transactionStarted, false);
    assert.equal(res.mode, "preview");
    assert.equal(res.total_rows, 2);
    assert.equal(res.valid_count, 2);
    assert.equal(res.error_count, 0);
    assert.equal(res.can_commit, true);
    assert.equal(res.valid_rows[0].medicine_name, "Panadol Extra");
    assert.equal(res.valid_rows[0].unit, "box");
    assert.equal(res.valid_rows[1].unit, "strip");
  } finally {
    pool.execute = origExecute;
    pool.getConnection = origGetConnection;
  }
});

test("Task 4: .xlsx buffer parses cleanly in preview mode", async () => {
  const origExecute = pool.execute;
  pool.execute = async (sql) => {
    if (String(sql).includes("FROM import_history")) return [[]];
    return [[]];
  };

  try {
    const exp = futureDate(300);
    const xlsxBuf = buildMinimalXlsxBuffer([
      ["medicine_name", "barcode", "batch_number", "expiry_date", "quantity", "purchase_price", "selling_price", "unit"],
      ["Cataflam 50mg", "6221003003003", "CAT-01", exp, "30", "35", "48", "box"],
    ]);

    const res = await importService.importOpeningStock(
      {
        buffer: xlsxBuf,
        fileName: "opening.xlsx",
        branchId: 2,
        mode: "preview",
      },
      { userId: 2, roleName: "manager", branchId: 2 },
    );

    assert.equal(res.total_rows, 1);
    assert.equal(res.valid_count, 1);
    assert.equal(res.error_count, 0);
    assert.equal(res.can_commit, true);
    assert.equal(res.valid_rows[0].medicine_name, "Cataflam 50mg");
    assert.equal(res.valid_rows[0].quantity, 30);
  } finally {
    pool.execute = origExecute;
  }
});

test("Task 4 (XLSX): parses xl/sharedStrings.xml (Arabic & English) and Excel serial dates (46500 -> 2027-04-23)", async () => {
  const origExecute = pool.execute;
  pool.execute = async (sql) => {
    if (String(sql).includes("FROM import_history")) return [[]];
    return [[]];
  };

  try {
    const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="12" uniqueCount="12">
  <si><t>اسم الدواء</t></si>
  <si><t>الباركود</t></si>
  <si><t>رقم التشغيلة</t></si>
  <si><t>تاريخ الصلاحية</t></si>
  <si><t>الكمية</t></si>
  <si><t>سعر الشراء</t></si>
  <si><t>سعر البيع</t></si>
  <si><t>الوحدة</t></si>
  <si><t>بنادول إكسترا 500</t></si>
  <si><t>6221009998887</t></si>
  <si><t>AR-BATCH-01</t></si>
  <si><t>علبة</t></si>
</sst>`;

    const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="s"><v>0</v></c>
      <c r="B1" t="s"><v>1</v></c>
      <c r="C1" t="s"><v>2</v></c>
      <c r="D1" t="s"><v>3</v></c>
      <c r="E1" t="s"><v>4</v></c>
      <c r="F1" t="s"><v>5</v></c>
      <c r="G1" t="s"><v>6</v></c>
      <c r="H1" t="s"><v>7</v></c>
    </row>
    <row r="2">
      <c r="A2" t="s"><v>8</v></c>
      <c r="B2" t="s"><v>9</v></c>
      <c r="C2" t="s"><v>10</v></c>
      <c r="D2"><v>46500</v></c>
      <c r="E2"><v>25</v></c>
      <c r="F2"><v>40</v></c>
      <c r="G2"><v>55</v></c>
      <c r="H2" t="s"><v>11</v></c>
    </row>
  </sheetData>
</worksheet>`;

    const xlsxBuf = Buffer.from(
      zipSync({
        "xl/sharedStrings.xml": strToU8(sharedStringsXml),
        "xl/worksheets/sheet1.xml": strToU8(sheetXml),
      }),
    );

    const res = await importService.importOpeningStock(
      {
        buffer: xlsxBuf,
        fileName: "arabic_shared_strings_serial_date.xlsx",
        branchId: 1,
        mode: "preview",
      },
      { userId: 1, roleName: "admin", branchId: null },
    );

    assert.equal(res.error_count, 0);
    assert.equal(res.can_commit, true);
    assert.equal(res.valid_rows[0].medicine_name, "بنادول إكسترا 500");
    assert.equal(res.valid_rows[0].expiry_date, "2027-04-23");
    assert.equal(res.valid_rows[0].unit, "box");
    assert.equal(res.valid_rows[0].quantity, 25);
  } finally {
    pool.execute = origExecute;
  }
});

test("Task 4 (XLSX Security): rejects zip-bomb (>20MB uncompressed) and oversized row count (>5000 rows)", async () => {
  const origExecute = pool.execute;
  pool.execute = async () => [[]];

  try {
    // 1. Zip bomb: 21 MB of zeros/spaces inside sheet1.xml (compresses to ~20 KB)
    const bombPayload = `<worksheet><sheetData>${" ".repeat(21 * 1024 * 1024)}</sheetData></worksheet>`;
    const bombBuf = Buffer.from(
      zipSync({
        "xl/worksheets/sheet1.xml": strToU8(bombPayload),
      }),
    );
    assert.ok(bombBuf.length < 1024 * 1024, "Compressed zip bomb should be small (<1MB) to prove decompression guard");

    await assert.rejects(
      () =>
        importService.importOpeningStock(
          { buffer: bombBuf, fileName: "bomb.xlsx", branchId: 1, mode: "preview" },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => {
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /exceeds safety limit/i);
        return true;
      },
    );

    // 2. Oversized row count (> 5,000 data rows)
    const header = `<row r="1"><c r="A1" t="inlineStr"><is><t>medicine_name</t></is></c><c r="B1" t="inlineStr"><is><t>quantity</t></is></c></row>`;
    const dataRows = [];
    for (let i = 2; i <= 5005; i += 1) {
      dataRows.push(`<row r="${i}"><c r="A${i}" t="inlineStr"><is><t>M${i}</t></is></c><c r="B${i}"><v>1</v></c></row>`);
    }
    const bigSheetXml = `<worksheet><sheetData>${header}${dataRows.join("")}</sheetData></worksheet>`;
    const bigBuf = Buffer.from(zipSync({ "xl/worksheets/sheet1.xml": strToU8(bigSheetXml) }));

    await assert.rejects(
      () =>
        importService.importOpeningStock(
          { buffer: bigBuf, fileName: "too_many_rows.xlsx", branchId: 1, mode: "preview" },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => {
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /Maximum 5,000 rows/i);
        return true;
      },
    );
  } finally {
    pool.execute = origExecute;
  }
});

test("Task 4: Partial errors (duplicate barcode, expired date, negative/zero price/qty, invalid unit) block commit (All-or-Nothing)", async () => {
  const origExecute = pool.execute;
  const origGetConnection = pool.getConnection;
  let commitAttempted = false;

  pool.execute = async (sql) => {
    if (String(sql).includes("FROM import_history")) return [[]];
    return [[]];
  };
  pool.getConnection = async () => {
    commitAttempted = true;
    throw new Error("Transaction must NOT start when validation errors exist");
  };

  try {
    const validExp = futureDate(365);
    const expiredExp = pastDate(15);
    const badCsv =
      "medicine_name,barcode,batch_number,expiry_date,quantity,purchase_price,selling_price,unit\n" +
      `Panadol,6229990001111,B1,${validExp},10,20,30,box\n` +
      `Brufen,6229990001111,B2,${validExp},10,20,30,box\n` + // Duplicate barcode for different medicine
      `ExpiredMed,6229990002222,B3,${expiredExp},10,20,30,box\n` + // Expired date
      `NegQtyMed,6229990003333,B4,${validExp},-5,20,30,box\n` + // Negative quantity
      `ZeroPriceMed,6229990004444,B5,${validExp},5,0,0,box\n` + // Zero prices
      `BadUnitMed,6229990005555,B6,${validExp},5,10,15,gallon\n`; // Invalid unit

    const preview = await importService.importOpeningStock(
      {
        buffer: Buffer.from(badCsv, "utf8"),
        fileName: "bad_sheet.csv",
        branchId: 1,
        mode: "preview",
      },
      { userId: 1, roleName: "admin", branchId: null },
    );

    assert.equal(preview.can_commit, false);
    assert.equal(preview.valid_count, 1);
    assert.equal(preview.error_count, 5);
    assert.ok(preview.errors.some((e) => e.row === 3 && /duplicate barcode/i.test(e.reason)));
    assert.ok(preview.errors.some((e) => e.row === 4 && /expired/i.test(e.reason)));
    assert.ok(preview.errors.some((e) => e.row === 5 && /quantity/i.test(e.reason)));
    assert.ok(preview.errors.some((e) => e.row === 6 && /price/i.test(e.reason)));
    assert.ok(preview.errors.some((e) => e.row === 7 && /unit/i.test(e.reason)));

    await assert.rejects(
      () =>
        importService.importOpeningStock(
          {
            buffer: Buffer.from(badCsv, "utf8"),
            fileName: "bad_sheet.csv",
            branchId: 1,
            mode: "commit",
          },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => {
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /All-or-Nothing/i);
        return true;
      },
    );
    assert.equal(commitAttempted, false);
  } finally {
    pool.execute = origExecute;
    pool.getConnection = origGetConnection;
  }
});

test("Task 4: Valid commit runs in single transaction, logs opening_stock + import_history, and rejects duplicate re-upload with 409", async () => {
  const origExecute = pool.execute;
  const origGetConnection = pool.getConnection;
  const origLogAudit = auditLogger.logAudit;

  const committedHashes = new Set();
  const executedSqls = [];
  let txBegan = false;
  let txCommitted = false;
  let auditLogged = false;

  pool.execute = async (sql, params) => {
    if (String(sql).includes("FROM import_history")) {
      const hash = params[1];
      if (committedHashes.has(hash)) {
        return [[{ import_id: 77, file_name: "clean_import.csv", created_at: "2026-12-17" }]];
      }
      return [[]];
    }
    return [[]];
  };

  pool.getConnection = async () => ({
    beginTransaction: async () => { txBegan = true; },
    commit: async () => { txCommitted = true; },
    rollback: async () => {},
    release: () => {},
    execute: async (sql, params) => {
      const q = String(sql);
      executedSqls.push({ q, params });
      if (q.includes("SELECT category_id FROM categories")) return [[]];
      if (q.includes("INSERT INTO categories")) return [{ insertId: 10 }];
      if (q.includes("SELECT medicine_id FROM medicines")) return [[]];
      if (q.includes("INSERT INTO medicines")) return [{ insertId: 101 }];
      if (q.includes("SELECT batch_id FROM batches")) return [[]];
      if (q.includes("INSERT INTO batches")) return [{ insertId: 201 }];
      if (q.includes("INSERT INTO inventory")) return [{ affectedRows: 1 }];
      if (q.includes("INSERT INTO stock_movements")) return [{ insertId: 301 }];
      if (q.includes("INSERT INTO import_history")) {
        committedHashes.add(params[2]);
        return [{ insertId: 77 }];
      }
      return [[]];
    },
  });

  auditLogger.logAudit = async () => {
    auditLogged = true;
  };

  try {
    const exp = futureDate(365);
    const cleanCsv = Buffer.from(
      `medicine_name,barcode,batch_number,expiry_date,quantity,purchase_price,selling_price,unit\n` +
      `Voltaren 50mg,6221112223334,VOL-01,${exp},40,25,35,box\n`,
      "utf8",
    );

    const res = await importService.importOpeningStock(
      { buffer: cleanCsv, fileName: "clean_import.csv", branchId: 1, mode: "commit" },
      { userId: 1, roleName: "admin", branchId: null },
    );

    assert.equal(txBegan, true);
    assert.equal(txCommitted, true);
    assert.equal(auditLogged, true);
    assert.equal(res.mode, "commit");
    assert.equal(res.import_id, 77);
    assert.equal(res.total_units_added, 40);
    assert.ok(executedSqls.some((s) => s.q.includes("INSERT INTO stock_movements") && s.q.includes("'opening_stock'")));
    assert.ok(executedSqls.some((s) => s.q.includes("INSERT INTO import_history")));

    // Re-uploading the exact same file without force must fail with 409
    await assert.rejects(
      () =>
        importService.importOpeningStock(
          { buffer: cleanCsv, fileName: "clean_import.csv", branchId: 1, mode: "commit" },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => {
        assert.equal(err.statusCode, 409);
        assert.match(err.message, /Duplicate file detected/i);
        return true;
      },
    );
  } finally {
    pool.execute = origExecute;
    pool.getConnection = origGetConnection;
    auditLogger.logAudit = origLogAudit;
  }
});

test("Task 5: computeForecastAccuracy safely handles zero-demand items without division-by-zero", () => {
  // Case 1: ALL items have actual_demand === 0
  const allZero = pilotKpisService.computeForecastAccuracy([
    { actual_demand: 0, forecast_demand: 4 },
    { actual_demand: 0, forecast_demand: 0 },
  ]);
  assert.equal(allZero.active_demand.item_count, 0);
  assert.equal(allZero.active_demand.wape_pct, null);
  assert.equal(allZero.active_demand.mae, null);
  assert.equal(allZero.intermittent_zero_demand.item_count, 2);
  assert.equal(allZero.intermittent_zero_demand.wape_pct, null);
  assert.equal(allZero.intermittent_zero_demand.mae, 2);

  // Case 2: Mixed active (actual > 0) and zero-demand (actual === 0)
  const mixed = pilotKpisService.computeForecastAccuracy([
    { actual_demand: 100, forecast_demand: 90 }, // absErr = 10
    { actual_demand: 100, forecast_demand: 110 }, // absErr = 10 -> active sum = 200, err = 20 => WAPE = 10%, MAE = 10
    { actual_demand: 0, forecast_demand: 6 }, // zero-demand: absErr = 6 => MAE = 6, WAPE = null
  ]);
  assert.equal(mixed.active_demand.item_count, 2);
  assert.equal(mixed.active_demand.total_actual_units, 200);
  assert.equal(mixed.active_demand.wape_pct, 10);
  assert.equal(mixed.active_demand.mae, 10);
  assert.equal(mixed.intermittent_zero_demand.item_count, 1);
  assert.equal(mixed.intermittent_zero_demand.wape_pct, null);
  assert.equal(mixed.intermittent_zero_demand.mae, 6);
});

test("Task 5: getPilotBaselines computes baseline vs assisted comparison deltas accurately", async () => {
  const origExecute = pool.execute;

  pool.execute = async () => [[
    {
      baseline_id: 2,
      branch_id: 1,
      branch_name: "Maadi",
      label: "Week 4 Assisted",
      mode: "assisted",
      period_days: 30,
      metrics_json: JSON.stringify({
        stockout: { stockout_rate_pct: 4.5 },
        expiry: { expiry_loss_value: 1200, near_expiry_exposure_value: 5000 },
      }),
      notes: "After AI assisted ordering",
      created_by_name: "Admin",
      created_at: "2026-12-17",
    },
    {
      baseline_id: 1,
      branch_id: 1,
      branch_name: "Maadi",
      label: "Week 1 Baseline",
      mode: "baseline",
      period_days: 30,
      metrics_json: JSON.stringify({
        stockout: { stockout_rate_pct: 12.0 },
        expiry: { expiry_loss_value: 3500, near_expiry_exposure_value: 9200 },
      }),
      notes: "Initial snapshot",
      created_by_name: "Admin",
      created_at: "2026-11-17",
    },
  ]];

  try {
    const res = await pilotKpisService.getPilotBaselines(
      { branchId: 1 },
      { userId: 1, roleName: "admin", branchId: null },
    );
    assert.equal(res.items.length, 2);
    assert.ok(res.comparison);
    assert.equal(res.comparison.baseline_label, "Week 1 Baseline");
    assert.equal(res.comparison.current_label, "Week 4 Assisted");
    assert.equal(res.comparison.stockout_rate_delta_pct, -7.5);
    assert.equal(res.comparison.expiry_loss_delta_egp, -2300);
    assert.equal(res.comparison.near_expiry_exposure_delta_egp, -4200);
  } finally {
    pool.execute = origExecute;
  }
});
