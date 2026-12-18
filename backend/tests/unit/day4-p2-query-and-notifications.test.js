const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { rejectCamelCaseQueryParams } = require("../../src/shared/middleware/query-params.middleware");

const REPO_ROOT = path.resolve(__dirname, "../../..");

describe("P2 Quick Fixes — Strict snake_case Query Params & Bilingual Arabic Notifications", () => {
  it("P2-1: rejectCamelCaseQueryParams rejects ?branchId= and ?medicineId= with 400 and allows snake_case", () => {
    // 1. ?branchId=2 -> 400
    let capturedErr = null;
    rejectCamelCaseQueryParams({ query: { branchId: "2" } }, {}, (err) => {
      capturedErr = err || null;
    });
    assert.ok(capturedErr, "Must reject camelCase branchId");
    assert.equal(capturedErr.statusCode, 400);
    assert.match(capturedErr.message, /Use snake_case 'branch_id'/);

    // 2. ?medicineId=10 -> 400
    capturedErr = null;
    rejectCamelCaseQueryParams({ query: { medicineId: "10" } }, {}, (err) => {
      capturedErr = err || null;
    });
    assert.ok(capturedErr, "Must reject camelCase medicineId");
    assert.equal(capturedErr.statusCode, 400);
    assert.match(capturedErr.message, /Use snake_case 'medicine_id'/);

    // 3. ?branch_id=2&limit=50 -> allowed
    capturedErr = "unset";
    rejectCamelCaseQueryParams({ query: { branch_id: "2", limit: "50" } }, {}, (err) => {
      capturedErr = err || null;
    });
    assert.equal(capturedErr, null, "Valid snake_case query params must pass");
  });

  it("P2-2: Automatic notifications include Arabic text while preserving Periodic AI Monitoring Report tag", () => {
    const monSrc = fs.readFileSync(
      path.join(REPO_ROOT, "backend/src/features/monitoring/monitoring.scheduler.js"),
      "utf8",
    );
    const trSrc = fs.readFileSync(
      path.join(REPO_ROOT, "backend/src/features/transfers/transfer.service.js"),
      "utf8",
    );
    const recSrc = fs.readFileSync(
      path.join(REPO_ROOT, "backend/src/features/recommendations/recommendation.service.js"),
      "utf8",
    );

    assert.match(monSrc, /تقرير مراقبة الذكاء الاصطناعي الدوري \| Periodic AI Monitoring Report/);
    assert.match(trSrc, /طلب تحويل جديد #/);
    assert.match(recSrc, /توصية ذكاء اصطناعي جديدة/);
    assert.match(recSrc, /بلاغ نواقص فرع من/);
  });
});
