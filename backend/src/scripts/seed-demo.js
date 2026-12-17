const bcrypt = require("bcryptjs");
const env = require("../config/env");
const pool = require("../config/db");
const { withTransaction } = require("../shared/utils/branch-scope");

const assertDemoSeedAllowed = (envObj = process.env) => {
  const nodeEnv = String(envObj.NODE_ENV || "").trim().toLowerCase();
  if (nodeEnv === "production") {
    throw new Error("BLOCKED: Demo seeding is strictly prohibited when NODE_ENV=production.");
  }
  if (String(envObj.ALLOW_DEMO_SEED || "").trim().toLowerCase() !== "true") {
    throw new Error("BLOCKED: Set ALLOW_DEMO_SEED=true explicitly to run demo seeding in non-production.");
  }
};

const DEMO_BRANCHES = [
  { branch_code: "MAIN-001", branch_name: "Main Branch - Nasr City", location: "Nasr City, Cairo", phone: "0223456789" },
  { branch_code: "MAADI-002", branch_name: "Maadi Branch", location: "Maadi, Cairo", phone: "0223456790" },
  { branch_code: "ZAM-003", branch_name: "Zamalek Branch", location: "Zamalek, Cairo", phone: "0223456791" },
  { branch_code: "ALEX-004", branch_name: "Alexandria Semouha Branch", location: "Semouha, Alexandria", phone: "034200100" },
  { branch_code: "GIZA-005", branch_name: "Giza Dokki Branch", location: "Dokki, Giza", phone: "0233350011" },
];

const DEMO_USERS = [
  { full_name: "memo", email: "memo@gmail.com", pass: "Memo@1234", role: "admin", branchCode: "MAIN-001" },
  { full_name: "test.mg", email: "test.mg@gmail.com", pass: "Manager@1234567", role: "manager", branchCode: "MAADI-002" },
  { full_name: "test.pharma", email: "test.pharma@gmail.com", pass: "Pharma@1234", role: "pharmacist", branchCode: "MAADI-002" },
  { full_name: "test.staff", email: "test.staff@gmail.com", pass: "Staff@1234", role: "inventory_staff", branchCode: "MAADI-002" },
];

const NO_ADMIN = process.argv.includes("--no-admin");

async function seedDemo() {
  console.log(`Seeding idempotent demo state on database "${env.db.name}"...`);

  await withTransaction(pool, async (conn) => {
    // 1. Ensure roles exist
    for (const roleName of ["admin", "manager", "pharmacist", "inventory_staff"]) {
      await conn.execute(
        `INSERT INTO roles (role_name, description)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE role_name = VALUES(role_name)`,
        [roleName, `System ${roleName} role`],
      );
    }

    // 2. Ensure branches exist and are active
    const branchIdByCode = {};
    for (const b of DEMO_BRANCHES) {
      await conn.execute(
        `INSERT INTO branches (branch_code, branch_name, address, phone, is_active)
         VALUES (?, ?, ?, ?, TRUE)
         ON DUPLICATE KEY UPDATE
           branch_name = VALUES(branch_name),
           address = VALUES(address),
           is_active = TRUE`,
        [b.branch_code, b.branch_name, b.location, b.phone],
      );
      const [[row]] = await conn.execute(
        "SELECT branch_id FROM branches WHERE branch_code = ? LIMIT 1",
        [b.branch_code],
      );
      branchIdByCode[b.branch_code] = row.branch_id;
    }

    // 3. Ensure Demo accounts exist and are active with known passwords
    const usersToSeed = NO_ADMIN ? DEMO_USERS.filter((u) => u.role !== "admin") : DEMO_USERS;
    for (const u of usersToSeed) {
      const [[roleRow]] = await conn.execute(
        "SELECT role_id FROM roles WHERE role_name = ? LIMIT 1",
        [u.role],
      );
      const passwordHash = await bcrypt.hash(u.pass, 10);
      const branchId = branchIdByCode[u.branchCode];

      await conn.execute(
        `INSERT INTO users (full_name, email, password_hash, role_id, branch_id, account_status)
         VALUES (?, ?, ?, ?, ?, 'active')
         ON DUPLICATE KEY UPDATE
           full_name = VALUES(full_name),
           password_hash = VALUES(password_hash),
           role_id = VALUES(role_id),
           branch_id = VALUES(branch_id),
           account_status = 'active'`,
        [u.full_name, u.email, passwordHash, roleRow.role_id, branchId],
      );
    }

    const maadiId = branchIdByCode["MAADI-002"];
    const mainId = branchIdByCode["MAIN-001"];
    const zamalekId = branchIdByCode["ZAM-003"];
    const alexId = branchIdByCode["ALEX-004"];
    const gizaId = branchIdByCode["GIZA-005"];

    // 4. Cancel stale pending transfers/purchases for Maadi so demo queue starts clean
    await conn.execute(
      `UPDATE transfers SET status = 'cancelled' WHERE status = 'pending' AND (source_branch_id = ? OR destination_branch_id = ?)`,
      [maadiId, maadiId],
    );
    await conn.execute(
      `UPDATE purchases SET status = 'cancelled' WHERE status = 'pending' AND branch_id = ?`,
      [maadiId],
    );

    // 5. Reset demo inventory scenarios (Augmentin transfer B->A, Amoxil POS, Cefotax purchase)
    const [[b1]] = await conn.execute("SELECT batch_id FROM batches WHERE medicine_id = 1 ORDER BY batch_id ASC LIMIT 1");
    if (b1) {
      await conn.execute("UPDATE medicines SET minimum_stock = 20 WHERE medicine_id = 1");
      await conn.execute(
        `UPDATE inventory i JOIN batches b ON i.batch_id = b.batch_id
         SET i.quantity = 0, i.reserved_quantity = 0
         WHERE b.medicine_id = 1 AND i.batch_id <> ?`,
        [b1.batch_id],
      );
      for (const [bId, qty] of [[maadiId, 5], [mainId, 100], [zamalekId, 20], [alexId, 20], [gizaId, 20]]) {
        await conn.execute(
          `INSERT INTO inventory (branch_id, batch_id, quantity, reserved_quantity)
           VALUES (?, ?, ?, 0)
           ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), reserved_quantity = 0`,
          [bId, b1.batch_id, qty],
        );
      }
    }

    const [[b2]] = await conn.execute("SELECT batch_id FROM batches WHERE medicine_id = 2 ORDER BY batch_id ASC LIMIT 1");
    if (b2) {
      await conn.execute(
        `INSERT INTO inventory (branch_id, batch_id, quantity, reserved_quantity)
         VALUES (?, ?, 40, 0)
         ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), reserved_quantity = 0`,
        [maadiId, b2.batch_id],
      );
    }

    const [[b5]] = await conn.execute("SELECT batch_id FROM batches WHERE medicine_id = 5 ORDER BY batch_id ASC LIMIT 1");
    if (b5) {
      await conn.execute("UPDATE medicines SET minimum_stock = 20 WHERE medicine_id = 5");
      await conn.execute(
        `UPDATE inventory i JOIN batches b ON i.batch_id = b.batch_id
         SET i.quantity = 0, i.reserved_quantity = 0
         WHERE b.medicine_id = 5 AND i.batch_id <> ?`,
        [b5.batch_id],
      );
      for (const [bId, qty] of [[maadiId, 3], [mainId, 5], [zamalekId, 5], [alexId, 5], [gizaId, 5]]) {
        await conn.execute(
          `INSERT INTO inventory (branch_id, batch_id, quantity, reserved_quantity)
           VALUES (?, ?, ?, 0)
           ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), reserved_quantity = 0`,
          [bId, b5.batch_id, qty],
        );
      }
    }
  });

  console.log("Demo seed completed cleanly.");
}

if (require.main === module) {
  try {
    assertDemoSeedAllowed();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  seedDemo()
    .catch((err) => {
      console.error("Demo seed failed:", err.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}

module.exports = { assertDemoSeedAllowed, seedDemo };
