const delay = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const USERS = [
  { id: 1, name: 'Salah', email: 'admin@test.com', password: '123456', role: 'branch_manager', branchId: 1 },
  { id: 2, name: 'Mona Adel', email: 'staff@test.com', password: '123456', role: 'branch_employee', branchId: 1 },
  { id: 3, name: 'Karim Nabil', email: 'central@test.com', password: '123456', role: 'central_management', branchId: null },
  { id: 4, name: 'Omar Hassan', email: 'sysadmin@test.com', password: '123456', role: 'system_admin', branchId: null },
];

let branches = [
  { id: 1, name: 'Nasr City Main', code: 'BR-01', city: 'Cairo', address: '14 Abbas El Akkad St', managerName: 'Salah', phone: '01012345671', status: 'active' },
  { id: 2, name: 'Maadi Degla', code: 'BR-02', city: 'Cairo', address: '8 Road 233, Degla', managerName: 'Nourhan Tarek', phone: '01012345672', status: 'active' },
  { id: 3, name: 'Zamalek Nile', code: 'BR-03', city: 'Cairo', address: '22 Brazil St, Zamalek', managerName: 'Youssef Samir', phone: '01012345673', status: 'active' },
];

let medicines = [
  { id: 18, name: 'Panadol Extra', genericName: 'Paracetamol / Caffeine', category: 'Analgesics', unit: 'Box', minThreshold: 20, unitPrice: 48 },
  { id: 21, name: 'Augmentin 1g', genericName: 'Amoxicillin / Clavulanate', category: 'Antibiotics', unit: 'Box', minThreshold: 15, unitPrice: 135 },
  { id: 30, name: 'Brufen 400mg', genericName: 'Ibuprofen', category: 'Anti-inflammatory', unit: 'Box', minThreshold: 15, unitPrice: 52 },
  { id: 42, name: 'Concor 5mg', genericName: 'Bisoprolol', category: 'Cardiovascular', unit: 'Box', minThreshold: 20, unitPrice: 74 },
  { id: 55, name: 'Insulin Lantus', genericName: 'Insulin Glargine', category: 'Diabetes', unit: 'Pen', minThreshold: 10, unitPrice: 410 },
  { id: 63, name: 'Antinal 200mg', genericName: 'Nifuroxazide', category: 'Gastrointestinal', unit: 'Box', minThreshold: 18, unitPrice: 36 },
  { id: 71, name: 'Zyrtec 10mg', genericName: 'Cetirizine', category: 'Antihistamine', unit: 'Box', minThreshold: 15, unitPrice: 44 },
  { id: 84, name: 'Nexium 40mg', genericName: 'Esomeprazole', category: 'Gastrointestinal', unit: 'Box', minThreshold: 12, unitPrice: 195 },
];

let inventory = [
  { branchId: 1, medicineId: 18, medicineName: 'Panadol Extra', batchNumber: 'P-2027-04', expiryDate: '2027-04-30', quantity: 42, avgDailyDemand: 4.5 },
  { branchId: 1, medicineId: 21, medicineName: 'Augmentin 1g', batchNumber: 'A-2026-12', expiryDate: '2026-12-20', quantity: 5, avgDailyDemand: 3.2 },
  { branchId: 1, medicineId: 42, medicineName: 'Concor 5mg', batchNumber: 'C-2027-08', expiryDate: '2027-08-15', quantity: 28, avgDailyDemand: 2.0 },
  { branchId: 1, medicineId: 55, medicineName: 'Insulin Lantus', batchNumber: 'I-2026-11', expiryDate: '2026-11-25', quantity: 4, avgDailyDemand: 1.5 },
  { branchId: 2, medicineId: 18, medicineName: 'Panadol Extra', batchNumber: 'P-2027-06', expiryDate: '2027-06-15', quantity: 120, avgDailyDemand: 3.0 },
  { branchId: 2, medicineId: 21, medicineName: 'Augmentin 1g', batchNumber: 'A-2027-05', expiryDate: '2027-05-10', quantity: 64, avgDailyDemand: 1.8 },
  { branchId: 2, medicineId: 30, medicineName: 'Brufen 400mg', batchNumber: 'B-2026-12', expiryDate: '2026-12-10', quantity: 3, avgDailyDemand: 2.4 },
  { branchId: 2, medicineId: 63, medicineName: 'Antinal 200mg', batchNumber: 'N-2027-09', expiryDate: '2027-09-01', quantity: 52, avgDailyDemand: 2.1 },
  { branchId: 3, medicineId: 30, medicineName: 'Brufen 400mg', batchNumber: 'B-2027-07', expiryDate: '2027-07-22', quantity: 78, avgDailyDemand: 2.0 },
  { branchId: 3, medicineId: 71, medicineName: 'Zyrtec 10mg', batchNumber: 'Z-2026-12', expiryDate: '2026-12-28', quantity: 9, avgDailyDemand: 2.8 },
  { branchId: 3, medicineId: 84, medicineName: 'Nexium 40mg', batchNumber: 'X-2027-10', expiryDate: '2027-10-12', quantity: 34, avgDailyDemand: 1.9 },
];

let transfers = [
  {
    id: 101,
    medicineId: 18,
    medicineName: 'Panadol Extra',
    batchNumber: 'P-2027-06',
    fromBranchId: 2,
    fromBranchName: 'Maadi Degla',
    toBranchId: 1,
    toBranchName: 'Nasr City Main',
    quantity: 25,
    status: 'completed',
    requestedBy: 'Salah',
    createdAt: '2026-11-30T10:15:00Z',
    notes: 'Rebalancing surplus stock before weekend rush.',
  },
  {
    id: 102,
    medicineId: 21,
    medicineName: 'Augmentin 1g',
    batchNumber: 'A-2027-05',
    fromBranchId: 2,
    fromBranchName: 'Maadi Degla',
    toBranchId: 1,
    toBranchName: 'Nasr City Main',
    quantity: 18,
    status: 'pending',
    requestedBy: 'Mona Adel',
    createdAt: '2026-12-01T14:30:00Z',
    notes: 'Nasr City running low on Augmentin 1g.',
  },
];

let purchases = [
  {
    id: 201,
    medicineId: 55,
    medicineName: 'Insulin Lantus',
    branchId: 1,
    branchName: 'Nasr City Main',
    supplier: 'PharmaOverseas Egypt',
    quantity: 20,
    estimatedCostEgp: 8200,
    status: 'pending',
    requestedBy: 'Salah',
    createdAt: '2026-12-01T16:00:00Z',
    notes: 'Cold-chain replenishment; current batch expired.',
  },
  {
    id: 202,
    medicineId: 71,
    medicineName: 'Zyrtec 10mg',
    branchId: 3,
    branchName: 'Zamalek Nile',
    supplier: 'Ibnsina Pharma',
    quantity: 30,
    estimatedCostEgp: 1320,
    status: 'approved',
    requestedBy: 'Youssef Samir',
    createdAt: '2026-11-29T09:40:00Z',
    notes: 'Seasonal allergy demand surge.',
  },
];

let recommendations = [
  {
    id: 301,
    type: 'transfer',
    medicineId: 21,
    medicineName: 'Augmentin 1g',
    batchNumber: 'A-2027-05',
    fromBranchId: 2,
    fromBranchName: 'Maadi Degla',
    toBranchId: 1,
    toBranchName: 'Nasr City Main',
    suggestedQty: 20,
    avgDailyDemand: 3.2,
    daysOfCover: 1.6,
    confidence: 0.94,
    status: 'pending',
    createdAt: '2026-12-02T00:30:00Z',
    agentNotes: {
      monitoring: 'Agent 1 detected Nasr City Main at 5 boxes (< threshold 15) and batch A-2026-12 expiring in 18 days.',
      decision: 'Agent 2 calculated Maadi Degla holds 64 usable boxes (35 days cover) and can safely transfer 20 boxes.',
      validation: 'Agent 3 verified batch A-2027-05 expiry > 150 days and confirmed transfer complies with branch reserve rules.',
    },
  },
  {
    id: 302,
    type: 'transfer',
    medicineId: 30,
    medicineName: 'Brufen 400mg',
    batchNumber: 'B-2027-07',
    fromBranchId: 3,
    fromBranchName: 'Zamalek Nile',
    toBranchId: 2,
    toBranchName: 'Maadi Degla',
    suggestedQty: 24,
    avgDailyDemand: 2.4,
    daysOfCover: 1.2,
    confidence: 0.91,
    status: 'pending',
    createdAt: '2026-12-02T00:45:00Z',
    agentNotes: {
      monitoring: 'Agent 1 flagged Maadi Degla Brufen 400mg at 3 boxes with batch B-2026-12 expiring in 8 days.',
      decision: 'Agent 2 proposed transferring 24 boxes from Zamalek Nile (78 boxes in stock, avg demand 2.0/day).',
      validation: 'Agent 3 confirmed Zamalek batch B-2027-07 is valid through 2027-07-22 with zero safety deficit.',
    },
  },
  {
    id: 303,
    type: 'purchase',
    medicineId: 55,
    medicineName: 'Insulin Lantus',
    batchNumber: null,
    fromBranchId: null,
    fromBranchName: 'External Supplier',
    toBranchId: 1,
    toBranchName: 'Nasr City Main',
    suggestedQty: 25,
    avgDailyDemand: 1.5,
    daysOfCover: 0,
    confidence: 0.97,
    status: 'pending',
    createdAt: '2026-12-02T01:10:00Z',
    agentNotes: {
      monitoring: 'Agent 1 detected expired batch I-2026-11 (4 pens) at Nasr City Main; usable stock is effectively 0.',
      decision: 'Agent 2 checked all branches (0 transferable pens available) and recommended purchasing 25 pens.',
      validation: 'Agent 3 verified no other branch holds surplus Insulin Lantus and flagged urgent cold-chain order.',
    },
  },
];

let auditLogs = [
  { id: 1, action: 'TRANSFER_COMPLETED', actor: 'Salah', target: 'Panadol Extra (25 units: Maadi -> Nasr City)', timestamp: '2026-11-30T11:00:00Z' },
  { id: 2, action: 'PURCHASE_APPROVED', actor: 'Karim Nabil', target: 'Zyrtec 10mg (30 units for Zamalek Nile)', timestamp: '2026-11-29T12:20:00Z' },
  { id: 3, action: 'AI_ALERT_RAISED', actor: 'Agent 1 (Monitoring)', target: 'Expired batch I-2026-11 detected at Nasr City Main', timestamp: '2026-12-02T01:05:00Z' },
];

let nextId = 400;

const branchNameOf = (id) => branches.find((b) => b.id === Number(id))?.name || `Branch #${id}`;

function daysUntil(dateString) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateString);
  return Math.ceil((target - today) / (1000 * 60 * 60 * 24));
}

function enrichInventoryItem(item) {
  const med = medicines.find((m) => m.id === item.medicineId);
  return {
    ...item,
    branchName: branchNameOf(item.branchId),
    minThreshold: med?.minThreshold ?? 10,
    unitPrice: med?.unitPrice ?? 50,
    daysToExpiry: daysUntil(item.expiryDate),
  };
}

function adjustInventory(branchId, medicineId, medicineName, batchNumber, delta) {
  const existing = inventory.find(
    (i) => i.branchId === Number(branchId) && i.medicineId === Number(medicineId) && (!batchNumber || i.batchNumber === batchNumber)
  );
  if (existing) {
    existing.quantity = Math.max(0, existing.quantity + delta);
    return;
  }
  if (delta > 0) {
    inventory.push({
      branchId: Number(branchId),
      medicineId: Number(medicineId),
      medicineName,
      batchNumber: batchNumber || `NEW-${new Date().getFullYear()}`,
      expiryDate: '2027-11-30',
      quantity: delta,
      avgDailyDemand: 2.0,
    });
  }
}

function buildAlerts() {
  const enriched = inventory.map(enrichInventoryItem);
  const lowStock = enriched.filter((i) => i.quantity < i.minThreshold);
  const expiringBatches = enriched
    .filter((i) => i.daysToExpiry <= 30)
    .sort((a, b) => a.daysToExpiry - b.daysToExpiry);

  return {
    lowStock,
    expiringBatches,
    summary: {
      lowStockCount: lowStock.length,
      expiringCount: expiringBatches.filter((i) => i.daysToExpiry >= 0).length,
      expiredCount: expiringBatches.filter((i) => i.daysToExpiry < 0).length,
    },
  };
}

function answerChatbot(question) {
  const q = (question || '').toLowerCase();
  const alerts = buildAlerts();

  if (q.includes('low') || q.includes('shortage') || q.includes('نواقص') || q.includes('ناقص')) {
    const list = alerts.lowStock.map((i) => `${i.medicineName} (${i.branchName}: ${i.quantity} left, threshold ${i.minThreshold})`).join('; ');
    return {
      reply: `Agent 3 (Read-only): Currently ${alerts.lowStock.length} inventory lines are below threshold: ${list || 'None'}.`,
      sources: ['inventory', 'alerts'],
    };
  }

  if (q.includes('expir') || q.includes('صلاحية') || q.includes('منتهي')) {
    const list = alerts.expiringBatches.map((i) => `${i.medicineName} [${i.batchNumber}] at ${i.branchName}: ${i.daysToExpiry < 0 ? 'EXPIRED' : `${i.daysToExpiry} days left`}`).join('; ');
    return {
      reply: `Agent 3 (Read-only): Found ${alerts.expiringBatches.length} batches expiring within 30 days or expired: ${list || 'None'}.`,
      sources: ['inventory', 'batches'],
    };
  }

  if (q.includes('recommend') || q.includes('ai') || q.includes('توصي')) {
    const pending = recommendations.filter((r) => r.status === 'pending');
    const list = pending.map((r) => `${r.medicineName}: ${r.type} ${r.suggestedQty} units -> ${r.toBranchName}`).join('; ');
    return {
      reply: `Agent 3 (Read-only): There are ${pending.length} pending AI recommendations awaiting human approval: ${list || 'All caught up!'}.`,
      sources: ['recommendations'],
    };
  }

  if (q.includes('branch') || q.includes('فرع') || q.includes('فروع')) {
    const summary = branches.map((b) => {
      const units = inventory.filter((i) => i.branchId === b.id).reduce((s, i) => s + i.quantity, 0);
      return `${b.name} (${b.code}): ${units} total units`;
    }).join(' | ');
    return {
      reply: `Agent 3 (Read-only): Active branches overview — ${summary}.`,
      sources: ['branches', 'inventory'],
    };
  }

  const matchedMed = medicines.find((m) => q.includes(m.name.toLowerCase().split(' ')[0]));
  if (matchedMed) {
    const lines = inventory.filter((i) => i.medicineId === matchedMed.id);
    const details = lines.map((l) => `${branchNameOf(l.branchId)}: ${l.quantity} units (batch ${l.batchNumber}, exp ${l.expiryDate})`).join('; ');
    return {
      reply: `Agent 3 (Read-only): ${matchedMed.name} (${matchedMed.genericName}) — ${details || 'No stock found across branches.'}`,
      sources: ['medicines', 'inventory'],
    };
  }

  return {
    reply: `Agent 3 (Read-only): I can answer questions about stock levels, low-stock alerts (${alerts.lowStock.length} active), expiring batches (${alerts.expiringBatches.length} flagged), branches (${branches.length}), specific medicines (e.g. Panadol, Augmentin, Insulin), or pending AI recommendations (${recommendations.filter((r) => r.status === 'pending').length}). I cannot modify inventory directly.`,
    sources: ['system'],
  };
}

export async function mockRequest(path, options = {}) {
  await delay();
  const [route, queryString] = path.split('?');
  const params = new URLSearchParams(queryString || '');
  const method = options.method || 'GET';
  const body = options.body ? JSON.parse(options.body) : {};

  if (route === '/auth/login' && method === 'POST') {
    const found = USERS.find((u) => u.email === body.email && u.password === body.password);
    if (found) {
      return {
        accessToken: `mock-token-${found.id}`,
        user: { id: found.id, name: found.name, email: found.email, role: found.role, branchId: found.branchId },
      };
    }
    const err = new Error('Invalid email or password');
    err.status = 401;
    throw err;
  }

  if (route === '/auth/register' && method === 'POST') {
    if (USERS.some((u) => u.email === body.email)) {
      const err = new Error('Email is already registered');
      err.status = 409;
      throw err;
    }
    return { message: 'Account created' };
  }

  if (route === '/dashboard/summary' && method === 'GET') {
    const alerts = buildAlerts();
    const totalUnits = inventory.reduce((sum, i) => sum + i.quantity, 0);
    return {
      kpis: {
        totalMedicines: medicines.length,
        totalUnits,
        lowStockAlerts: alerts.summary.lowStockCount,
        expiringSoon: alerts.summary.expiringCount + alerts.summary.expiredCount,
        pendingRecommendations: recommendations.filter((r) => r.status === 'pending').length,
        pendingOperations:
          transfers.filter((t) => t.status === 'pending').length +
          purchases.filter((p) => p.status === 'pending').length,
        activeBranches: branches.length,
        todaySalesEgp: 12840,
      },
      recentAlerts: [...alerts.lowStock.slice(0, 4)],
      recentAudit: auditLogs.slice(0, 5),
    };
  }

  if (route === '/inventory' && method === 'GET') {
    const branchId = params.get('branchId');
    const items = (branchId
      ? inventory.filter((i) => String(i.branchId) === branchId)
      : inventory
    ).map(enrichInventoryItem);
    return { items, pagination: { page: 1, limit: 50, total: items.length } };
  }

  if (route === '/branches' && method === 'GET') {
    const items = branches.map((b) => {
      const branchInv = inventory.filter((i) => i.branchId === b.id).map(enrichInventoryItem);
      return {
        ...b,
        totalUnits: branchInv.reduce((s, i) => s + i.quantity, 0),
        medicineLines: branchInv.length,
        lowStockCount: branchInv.filter((i) => i.quantity < i.minThreshold).length,
      };
    });
    return { items };
  }

  if (route === '/branches' && method === 'POST') {
    const created = {
      id: ++nextId,
      name: body.name,
      code: body.code || `BR-0${branches.length + 1}`,
      city: body.city || 'Cairo',
      address: body.address || '',
      managerName: body.managerName || 'Unassigned',
      phone: body.phone || '',
      status: 'active',
    };
    branches = [...branches, created];
    auditLogs.unshift({ id: ++nextId, action: 'BRANCH_CREATED', actor: 'System', target: `${created.name} (${created.code})`, timestamp: new Date().toISOString() });
    return created;
  }

  if (route === '/medicines' && method === 'GET') {
    const search = (params.get('search') || '').trim().toLowerCase();
    const category = params.get('category') || '';
    const page = Math.max(1, Number(params.get('page') || 1));
    const limit = Math.max(1, Number(params.get('limit') || 5));

    const enriched = medicines.map((m) => {
      const lines = inventory.filter((i) => i.medicineId === m.id);
      return {
        ...m,
        totalStock: lines.reduce((s, i) => s + i.quantity, 0),
        branchCount: new Set(lines.map((l) => l.branchId)).size,
      };
    });

    const filtered = enriched.filter((m) => {
      const matchesSearch = !search || m.name.toLowerCase().includes(search) || m.genericName.toLowerCase().includes(search);
      const matchesCat = !category || m.category === category;
      return matchesSearch && matchesCat;
    });

    const start = (page - 1) * limit;
    return {
      items: filtered.slice(start, start + limit),
      categories: [...new Set(medicines.map((m) => m.category))],
      pagination: { page, limit, total: filtered.length, totalPages: Math.max(1, Math.ceil(filtered.length / limit)) },
    };
  }

  if (route === '/medicines' && method === 'POST') {
    const created = {
      id: ++nextId,
      name: body.name,
      genericName: body.genericName || 'Generic',
      category: body.category || 'General',
      unit: body.unit || 'Box',
      minThreshold: Number(body.minThreshold || 10),
      unitPrice: Number(body.unitPrice || 50),
    };
    medicines = [...medicines, created];
    return created;
  }

  if (route === '/alerts' && method === 'GET') {
    return buildAlerts();
  }

  if (route === '/transfers' && method === 'GET') {
    return { items: transfers };
  }

  if (route === '/transfers' && method === 'POST') {
    const med = medicines.find((m) => m.id === Number(body.medicineId));
    const created = {
      id: ++nextId,
      medicineId: Number(body.medicineId),
      medicineName: med?.name || 'Medicine',
      batchNumber: body.batchNumber || 'AUTO-BATCH',
      fromBranchId: Number(body.fromBranchId),
      fromBranchName: branchNameOf(body.fromBranchId),
      toBranchId: Number(body.toBranchId),
      toBranchName: branchNameOf(body.toBranchId),
      quantity: Number(body.quantity),
      status: 'pending',
      requestedBy: body.requestedBy || 'Current User',
      createdAt: new Date().toISOString(),
      notes: body.notes || '',
    };
    transfers = [created, ...transfers];
    auditLogs.unshift({ id: ++nextId, action: 'TRANSFER_REQUESTED', actor: created.requestedBy, target: `${created.medicineName} (${created.quantity} units)`, timestamp: created.createdAt });
    return created;
  }

  const transferDecisionMatch = route.match(/^\/transfers\/(\d+)\/decision$/);
  if (transferDecisionMatch && method === 'PATCH') {
    const id = Number(transferDecisionMatch[1]);
    const item = transfers.find((t) => t.id === id);
    if (!item) throw new Error('Transfer not found');
    item.status = body.action === 'approve' ? 'completed' : 'rejected';
    if (body.action === 'approve') {
      adjustInventory(item.fromBranchId, item.medicineId, item.medicineName, item.batchNumber, -item.quantity);
      adjustInventory(item.toBranchId, item.medicineId, item.medicineName, item.batchNumber, item.quantity);
    }
    auditLogs.unshift({ id: ++nextId, action: `TRANSFER_${item.status.toUpperCase()}`, actor: body.actor || 'Manager', target: `${item.medicineName} (${item.quantity} units)`, timestamp: new Date().toISOString() });
    return item;
  }

  if (route === '/purchases' && method === 'GET') {
    return { items: purchases };
  }

  if (route === '/purchases' && method === 'POST') {
    const med = medicines.find((m) => m.id === Number(body.medicineId));
    const qty = Number(body.quantity);
    const created = {
      id: ++nextId,
      medicineId: Number(body.medicineId),
      medicineName: med?.name || 'Medicine',
      branchId: Number(body.branchId),
      branchName: branchNameOf(body.branchId),
      supplier: body.supplier || 'Ibnsina Pharma',
      quantity: qty,
      estimatedCostEgp: qty * (med?.unitPrice || 50),
      status: 'pending',
      requestedBy: body.requestedBy || 'Current User',
      createdAt: new Date().toISOString(),
      notes: body.notes || '',
    };
    purchases = [created, ...purchases];
    auditLogs.unshift({ id: ++nextId, action: 'PURCHASE_REQUESTED', actor: created.requestedBy, target: `${created.medicineName} (${created.quantity} units)`, timestamp: created.createdAt });
    return created;
  }

  const purchaseDecisionMatch = route.match(/^\/purchases\/(\d+)\/decision$/);
  if (purchaseDecisionMatch && method === 'PATCH') {
    const id = Number(purchaseDecisionMatch[1]);
    const item = purchases.find((p) => p.id === id);
    if (!item) throw new Error('Purchase order not found');
    item.status = body.action === 'approve' ? 'approved' : 'rejected';
    if (body.action === 'approve') {
      adjustInventory(item.branchId, item.medicineId, item.medicineName, null, item.quantity);
    }
    auditLogs.unshift({ id: ++nextId, action: `PURCHASE_${item.status.toUpperCase()}`, actor: body.actor || 'Manager', target: `${item.medicineName} (${item.quantity} units)`, timestamp: new Date().toISOString() });
    return item;
  }

  if (route === '/recommendations' && method === 'GET') {
    return { items: recommendations };
  }

  const recDecisionMatch = route.match(/^\/recommendations\/(\d+)\/decision$/);
  if (recDecisionMatch && method === 'POST') {
    const id = Number(recDecisionMatch[1]);
    const rec = recommendations.find((r) => r.id === id);
    if (!rec) throw new Error('Recommendation not found');
    rec.status = body.action === 'approve' ? 'approved' : 'rejected';

    if (body.action === 'approve') {
      if (rec.type === 'transfer') {
        adjustInventory(rec.fromBranchId, rec.medicineId, rec.medicineName, rec.batchNumber, -rec.suggestedQty);
        adjustInventory(rec.toBranchId, rec.medicineId, rec.medicineName, rec.batchNumber, rec.suggestedQty);
        transfers.unshift({
          id: ++nextId,
          medicineId: rec.medicineId,
          medicineName: rec.medicineName,
          batchNumber: rec.batchNumber,
          fromBranchId: rec.fromBranchId,
          fromBranchName: rec.fromBranchName,
          toBranchId: rec.toBranchId,
          toBranchName: rec.toBranchName,
          quantity: rec.suggestedQty,
          status: 'completed',
          requestedBy: 'AI Agent 2 (Approved)',
          createdAt: new Date().toISOString(),
          notes: rec.agentNotes.validation,
        });
      } else {
        const med = medicines.find((m) => m.id === rec.medicineId);
        purchases.unshift({
          id: ++nextId,
          medicineId: rec.medicineId,
          medicineName: rec.medicineName,
          branchId: rec.toBranchId,
          branchName: rec.toBranchName,
          supplier: 'PharmaOverseas Egypt',
          quantity: rec.suggestedQty,
          estimatedCostEgp: rec.suggestedQty * (med?.unitPrice || 100),
          status: 'approved',
          requestedBy: 'AI Agent 2 (Approved)',
          createdAt: new Date().toISOString(),
          notes: rec.agentNotes.validation,
        });
        adjustInventory(rec.toBranchId, rec.medicineId, rec.medicineName, null, rec.suggestedQty);
      }
    }

    auditLogs.unshift({
      id: ++nextId,
      action: `AI_RECOMMENDATION_${rec.status.toUpperCase()}`,
      actor: body.actor || 'Branch Manager',
      target: `${rec.medicineName} (${rec.type} ${rec.suggestedQty} -> ${rec.toBranchName})`,
      timestamp: new Date().toISOString(),
    });
    return rec;
  }

  if (route === '/reports/overview' && method === 'GET') {
    const branchStock = branches.map((b) => ({
      branchId: b.id,
      branchName: b.name,
      units: inventory.filter((i) => i.branchId === b.id).reduce((s, i) => s + i.quantity, 0),
    }));

    const demandByMedicine = medicines
      .map((m) => {
        const lines = inventory.filter((i) => i.medicineId === m.id);
        const dailyDemand = lines.reduce((s, i) => s + (i.avgDailyDemand || 0), 0);
        return {
          medicineId: m.id,
          name: m.name,
          dailyDemand: Number(dailyDemand.toFixed(1)),
          currentStock: lines.reduce((s, i) => s + i.quantity, 0),
        };
      })
      .sort((a, b) => b.dailyDemand - a.dailyDemand)
      .slice(0, 6);

    const monthlyTrend = [
      { month: 'Jul', salesUnits: 890, transfers: 6 },
      { month: 'Aug', salesUnits: 940, transfers: 8 },
      { month: 'Sep', salesUnits: 1020, transfers: 11 },
      { month: 'Oct', salesUnits: 1110, transfers: 9 },
      { month: 'Nov', salesUnits: 1260, transfers: 14 },
      { month: 'Dec', salesUnits: 1320, transfers: 12 },
    ];

    return { branchStock, demandByMedicine, monthlyTrend, auditLogs };
  }

  if (route === '/chat/ask' && method === 'POST') {
    return answerChatbot(body.question);
  }

  throw new Error(`Mock not implemented: ${method} ${route}`);
}
