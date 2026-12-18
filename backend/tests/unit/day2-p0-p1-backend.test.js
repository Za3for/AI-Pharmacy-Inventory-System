const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const auditService = require("../../src/features/audits/audit.service");
const auditRepository = require("../../src/features/audits/audit.repository");

const REPO_ROOT = path.resolve(__dirname, "../../..");

describe("Day 2 (P0/P1) Backend & DB — getAuditValidation Branch Isolation & Automated Daily Backup", () => {
  const originals = {
    findAuditById: auditRepository.findAuditById,
    findAuditRecommendations: auditRepository.findAuditRecommendations,
    findAuditValidations: auditRepository.findAuditValidations,
    findAuditFindings: auditRepository.findAuditFindings,
  };

  afterEach(() => {
    auditRepository.findAuditById = originals.findAuditById;
    auditRepository.findAuditRecommendations = originals.findAuditRecommendations;
    auditRepository.findAuditValidations = originals.findAuditValidations;
    auditRepository.findAuditFindings = originals.findAuditFindings;
  });

  it("P1-1: getAuditValidation strictly isolates branch manager to own branch (no cross-branch leakage) while admin sees all", async () => {
    auditRepository.findAuditById = async () => ({ audit_id: "AUD-1", status: "COMPLETED" });
    auditRepository.findAuditRecommendations = async () => [
      { recommendation_id: 101, destination_branch_id: 1, source_branch_id: null },
      { recommendation_id: 102, destination_branch_id: 2, source_branch_id: 3 },
      { recommendation_id: 103, destination_branch_id: 4, source_branch_id: 1 },
    ];
    auditRepository.findAuditValidations = async () => [
      { validation_id: 1, recommendation_id: "101", validation_status: "VALIDATED" },
      { validation_id: 2, recommendation_id: 102, validation_status: "VALIDATED" },
      { validation_id: 3, recommendation_id: 103, validation_status: "REJECTED" },
      { validation_id: 4, recommendation_id: 999, branch_id: 1, validation_status: "VALIDATED" },
    ];

    // Manager of branch 2 must ONLY see validation for rec 102 (not 101, 103, or 999)
    const mgr2Rows = await auditService.getAuditValidation("AUD-1", {
      userId: 20,
      roleName: "manager",
      branchId: 2,
    });
    assert.equal(mgr2Rows.length, 1);
    assert.equal(Number(mgr2Rows[0].recommendation_id), 102);

    // Manager without branchId or missing user gets empty list (fail-closed)
    assert.deepEqual(
      await auditService.getAuditValidation("AUD-1", { userId: 21, roleName: "manager", branchId: null }),
      [],
    );
    assert.deepEqual(await auditService.getAuditValidation("AUD-1", null), []);

    // Admin sees all 4 validation records
    const adminRows = await auditService.getAuditValidation("AUD-1", {
      userId: 1,
      roleName: "admin",
      branchId: null,
    });
    assert.equal(adminRows.length, 4);
  });

  it("P0-2: Automated daily MySQL backup scripts & GitHub Actions schedule exist with safe InnoDB + restore guards", () => {
    const backupScript = fs.readFileSync(path.join(REPO_ROOT, "scripts/backup-mysql.sh"), "utf8");
    const restoreScript = fs.readFileSync(path.join(REPO_ROOT, "scripts/verify-restore-mysql.sh"), "utf8");
    const workflowYml = fs.readFileSync(path.join(REPO_ROOT, ".github/workflows/daily-db-backup.yml"), "utf8");

    assert.match(backupScript, /--single-transaction/);
    assert.match(backupScript, /sha256sum/);
    assert.match(backupScript, /openssl enc -aes-256-cbc/);
    assert.doesNotMatch(backupScript, /mysqldump\.exe/i, "Linux backup script must not hardcode Windows mysqldump.exe");

    assert.match(restoreScript, /BLOCKED:.*MYSQLDATABASE/);
    assert.match(restoreScript, /sha256sum -c/);

    assert.match(workflowYml, /cron:\s*"0 1 \* \* \*"/);
    assert.match(workflowYml, /scripts\/backup-mysql\.sh/);
  });
});
