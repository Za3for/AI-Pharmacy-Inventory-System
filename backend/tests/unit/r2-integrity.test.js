const test = require("node:test");
const assert = require("node:assert/strict");

const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const transferRepository = require("../../src/features/transfers/transfer.repository");

test("R2.1 (H1): reconcileSellableLocationsTx trims sellable locations only and never touches Quarantine", async () => {
  const updates = [];
  const fakeConn = {
    execute: async (sql, params) => {
      if (/SELECT ils\.loc_stock_id/.test(sql)) {
        return [[
          { loc_stock_id: 1, location_id: 10, quantity: 6, is_sellable: 1, is_default: 1 },
          { loc_stock_id: 2, location_id: 11, quantity: 2, is_sellable: 1, is_default: 0 },
          { loc_stock_id: 3, location_id: 12, quantity: 4, is_sellable: 0, is_default: 0 },
        ]];
      }
      if (/UPDATE inventory_location_stock/.test(sql)) {
        updates.push({ take: params[0], locStockId: params[1] });
        return [{ affectedRows: 1 }];
      }
      return [[]];
    },
  };

  // Total allocated = 6 + 2 + 4 = 12; newTotalQty = 5 -> excess = 7
  // Should deduct 6 from loc_stock_id 1 and 1 from loc_stock_id 2, leaving Quarantine (loc_stock_id 3) untouched.
  await inventoryRepository.reconcileSellableLocationsTx(fakeConn, 1, 100, 5);

  assert.deepEqual(updates, [
    { take: 6, locStockId: 1 },
    { take: 1, locStockId: 2 },
  ]);
});

test("R2.1 (H1): reconcileSellableLocationsTx is a no-op when allocated <= newTotalQty", async () => {
  const updates = [];
  const fakeConn = {
    execute: async (sql, params) => {
      if (/SELECT ils\.loc_stock_id/.test(sql)) {
        return [[
          { loc_stock_id: 1, location_id: 10, quantity: 4, is_sellable: 1, is_default: 1 },
        ]];
      }
      if (/UPDATE inventory_location_stock/.test(sql)) {
        updates.push(params);
      }
      return [[]];
    },
  };

  await inventoryRepository.reconcileSellableLocationsTx(fakeConn, 1, 100, 10);
  assert.equal(updates.length, 0);
});

test("R2.1: transferRepository.lockSourceInventoryForTransfer subtracts non-sellable Quarantine stock", async () => {
  let capturedSql = "";
  const fakeConn = {
    execute: async (sql) => {
      capturedSql = sql;
      return [[{ inventory_id: 1, quantity: 10, reserved_quantity: 0, available_quantity: 4, is_expired: 0 }]];
    },
  };

  const row = await transferRepository.lockSourceInventoryForTransfer(fakeConn, 1, 55);
  assert.equal(row.available_quantity, 4);
  assert.match(capturedSql, /inventory_location_stock/);
  assert.match(capturedSql, /is_sellable = 0/);
});
