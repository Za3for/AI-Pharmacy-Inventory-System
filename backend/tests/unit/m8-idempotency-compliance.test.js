const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const saleService = require("../../src/features/sales/sale.service");
const saleRepository = require("../../src/features/sales/sale.repository");
const complianceService = require("../../src/features/compliance/compliance.service");
const complianceRepository = require("../../src/features/compliance/compliance.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");

const orig = {
  findIdempotentSale: saleRepository.findIdempotentSale,
  findEtaQueueById: complianceRepository.findEtaQueueById,
  markEtaReceiptRetried: complianceRepository.markEtaReceiptRetried,
  findDeliveryById: complianceRepository.findDeliveryById,
  settleDelivery: complianceRepository.settleDelivery,
  findInsuranceClaimById: complianceRepository.findInsuranceClaimById,
  collectInsuranceClaim: complianceRepository.collectInsuranceClaim,
  logAudit: auditLogger.logAudit,
  poolExecute: pool.execute,
  poolGetConnection: pool.getConnection,
};

afterEach(() => {
  saleRepository.findIdempotentSale = orig.findIdempotentSale;
  complianceRepository.findEtaQueueById = orig.findEtaQueueById;
  complianceRepository.markEtaReceiptRetried = orig.markEtaReceiptRetried;
  complianceRepository.findDeliveryById = orig.findDeliveryById;
  complianceRepository.settleDelivery = orig.settleDelivery;
  complianceRepository.findInsuranceClaimById = orig.findInsuranceClaimById;
  complianceRepository.collectInsuranceClaim = orig.collectInsuranceClaim;
  auditLogger.logAudit = orig.logAudit;
  pool.execute = orig.poolExecute;
  pool.getConnection = orig.poolGetConnection;
});

describe("Milestone M8 — Offline Idempotency, ETA Queue, Insurance Claims & Delivery Custody", () => {
  it("M8.1: recordSale replays saved receipt on duplicate Idempotency-Key without re-deducting stock", async () => {
    saleRepository.findIdempotentSale = async (key, branchId) => {
      if (key === "OFFLINE-KEY-123" && branchId === 2) {
        return { sale_id: 777, branch_id: 2, total_amount: 150, eta_uuid: "uuid-1" };
      }
      return null;
    };

    const res = await saleService.recordSale(
      {
        idempotency_key: "OFFLINE-KEY-123",
        items: [{ medicine_id: 1, quantity: 2 }],
      },
      { userId: 3, roleName: "pharmacist", branchId: 2 },
    );

    assert.equal(res.idempotent_replay, true);
    assert.equal(res.sale_id, 777);
    assert.equal(res.total_amount, 150);
  });

  it("M8.2: ETA retry, Delivery settlement, and Insurance collection enforce branch IDOR and prevent double-settlement", async () => {
    complianceRepository.findEtaQueueById = async () => ({
      queue_id: 10,
      branch_id: 3,
      receipt_uuid: "u-10",
      status: "failed",
    });
    // Manager of branch 1 cannot retry branch 3's ETA receipt (IDOR 403)
    await assert.rejects(
      () => complianceService.retryEtaReceipt(10, { userId: 2, roleName: "manager", branchId: 1 }),
      (err) => err.statusCode === 403,
    );

    complianceRepository.markEtaReceiptRetried = async () => 1;
    auditLogger.logAudit = async () => {};
    const retried = await complianceService.retryEtaReceipt(10, { userId: 1, roleName: "admin", branchId: null });
    assert.equal(retried.status, "submitted");

    // Delivery double-settlement blocked with 400
    complianceRepository.findDeliveryById = async () => ({
      custody_id: 5,
      branch_id: 1,
      cod_amount: 250,
      status: "settled",
    });
    await assert.rejects(
      () => complianceService.settleDeliveryOrder(5, {}, { userId: 2, roleName: "manager", branchId: 1 }),
      (err) => err.statusCode === 400 && /already settled/i.test(err.message),
    );

    // Insurance collection succeeds and logs audit
    let collectedCalled = false;
    complianceRepository.findInsuranceClaimById = async () => ({
      claim_id: 8,
      branch_id: 1,
      claim_amount: 420,
      status: "pending",
    });
    complianceRepository.collectInsuranceClaim = async () => {
      collectedCalled = true;
      return 1;
    };
    const collected = await complianceService.collectInsuranceClaim(
      8,
      { collected_amount: 420 },
      { userId: 2, roleName: "manager", branchId: 1 },
    );
    assert.equal(collectedCalled, true);
    assert.equal(collected.status, "collected");
    assert.equal(collected.collected_amount, 420);
  });

  it("SEC-M8-01: atomic UPDATE guard rejects concurrent double-settle and double-collect when affectedRows === 0", async () => {
    pool.execute = async () => [[]];
    pool.getConnection = async () => ({
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      execute: async () => [[]],
    });
    let auditCount = 0;
    auditLogger.logAudit = async () => {
      auditCount += 1;
    };

    complianceRepository.findDeliveryById = async () => ({
      custody_id: 6,
      branch_id: 1,
      cod_amount: 300,
      status: "out_for_delivery",
    });
    complianceRepository.settleDelivery = async () => 0; // lost race to concurrent request
    await assert.rejects(
      () => complianceService.settleDeliveryOrder(6, {}, { userId: 2, roleName: "manager", branchId: 1 }),
      (err) => err.statusCode === 400 && /already settled/i.test(err.message),
    );

    complianceRepository.findInsuranceClaimById = async () => ({
      claim_id: 9,
      branch_id: 1,
      claim_amount: 500,
      status: "pending",
    });
    complianceRepository.collectInsuranceClaim = async () => 0; // lost race to concurrent request
    await assert.rejects(
      () => complianceService.collectInsuranceClaim(9, {}, { userId: 2, roleName: "manager", branchId: 1 }),
      (err) => err.statusCode === 400 && /already collected/i.test(err.message),
    );

    assert.equal(auditCount, 0, "lost race must NOT write duplicate audit logs");
  });
});
