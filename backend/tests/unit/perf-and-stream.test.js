const test = require("node:test");
const assert = require("node:assert/strict");

const inventoryService = require("../../src/features/inventory/inventory.service");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const chatbotController = require("../../src/features/chatbot/chatbot.controller");
const chatbotService = require("../../src/features/chatbot/chatbot.service");

test("PERF-1: inventoryService.getInventory supports backward-compatible array and paginated modes", async () => {
  const origFind = inventoryRepository.findInventory;
  try {
    const sampleRow = {
      inventory_id: 1,
      branch_id: 1,
      medicine_id: 10,
      quantity: 20,
      reserved_quantity: 2,
      available_quantity: 18,
      minimum_stock: 5,
      purchase_price: 10,
      selling_price: 15,
      is_expired: 0,
      is_past_removal_date: 0,
    };

    // Unpaginated mode (backward-compatible array)
    inventoryRepository.findInventory = async () => [sampleRow];
    const unpaginated = await inventoryService.getInventory({}, { userId: 1, roleName: "admin", branchId: 1 });
    assert.ok(Array.isArray(unpaginated));
    assert.equal(unpaginated.length, 1);

    // Paginated mode ({ items, pagination })
    inventoryRepository.findInventory = async () => ({
      rows: [sampleRow],
      pagination: { page: 1, limit: 20, total: 100, totalPages: 5 },
    });
    const paginated = await inventoryService.getInventory(
      { page: 1, limit: 20 },
      { userId: 1, roleName: "admin", branchId: 1 },
    );
    assert.equal(paginated.items.length, 1);
    assert.equal(paginated.pagination.total, 100);
    assert.equal(paginated.pagination.totalPages, 5);
  } finally {
    inventoryRepository.findInventory = origFind;
  }
});

test("AI-STREAM: chatbotController.askStream emits SSE status, chunk, and done events with anti-buffering headers", async () => {
  const origAsk = chatbotService.askChatbot;
  chatbotService.askChatbot = async () => ({
    source: "gemini_copilot",
    read_only: true,
    branch_id: 1,
    answer: "Panadol Extra has 18 units available in Main Branch.",
    action_card: null,
    data: null,
  });

  try {
    const headers = {};
    const chunks = [];
    const req = {
      body: { question: "stock?" },
      user: { userId: 1, roleName: "admin", branchId: 1 },
      on: () => {},
    };
    const res = {
      writableEnded: false,
      setHeader: (k, v) => { headers[k] = v; },
      flushHeaders: () => {},
      write: (str) => { chunks.push(str); },
      end: () => { res.writableEnded = true; },
    };

    await chatbotController.askStream(req, res);

    assert.equal(headers["Content-Type"], "text/event-stream; charset=utf-8");
    assert.equal(headers["X-Accel-Buffering"], "no");
    assert.equal(res.writableEnded, true);

    const joined = chunks.join("");
    assert.match(joined, /event: status/);
    assert.match(joined, /event: chunk/);
    assert.match(joined, /event: done/);
    assert.match(joined, /Panadol Extra/);
  } finally {
    chatbotService.askChatbot = origAsk;
  }
});
