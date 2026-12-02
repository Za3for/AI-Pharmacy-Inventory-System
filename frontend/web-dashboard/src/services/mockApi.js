const delay = (ms = 220) => new Promise((r) => setTimeout(r, ms));

const USERS = [
  { user_id: 1, full_name: 'Salah', email: 'admin@test.com', password: '123456', role_id: 1, role_name: 'admin', branch_id: 1, account_status: 'active' },
  { user_id: 2, full_name: 'Mona Adel', email: 'staff@test.com', password: '123456', role_id: 3, role_name: 'pharmacist', branch_id: 1, account_status: 'active' },
  { user_id: 3, full_name: 'Karim Nabil', email: 'manager@test.com', password: '123456', role_id: 2, role_name: 'manager', branch_id: 2, account_status: 'active' },
];

let branches = [
  { branch_id: 1, branch_name: 'Nasr City Main', branch_code: 'BR-01', address: '14 Abbas El Akkad St', phone: '01012345671', is_active: true, user_count: 2 },
  { branch_id: 2, branch_name: 'Maadi Degla', branch_code: 'BR-02', address: '8 Road 233, Degla', phone: '01012345672', is_active: true, user_count: 1 },
  { branch_id: 3, branch_name: 'Zamalek Nile', branch_code: 'BR-03', address: '22 Brazil St, Zamalek', phone: '01012345673', is_active: true, user_count: 1 },
];

const categories = [
  { category_id: 1, category_name: 'Analgesics' },
  { category_id: 2, category_name: 'Antibiotics' },
  { category_id: 3, category_name: 'Cardiovascular' },
  { category_id: 4, category_name: 'Diabetes' },
  { category_id: 5, category_name: 'Gastrointestinal' },
];

const suppliers = [
  { supplier_id: 1, supplier_name: 'Ibnsina Pharma', contact_person: 'Hany Samir', phone: '0122000111', email: 'orders@ibnsina.test' },
  { supplier_id: 2, supplier_name: 'PharmaOverseas Egypt', contact_person: 'Salma Adel', phone: '0122000222', email: 'sales@pharmaoverseas.test' },
];

let medicines = [
  { medicine_id: 18, category_id: 1, category_name: 'Analgesics', medicine_name: 'Panadol Extra', generic_name: 'Paracetamol / Caffeine', unit: 'Box', minimum_stock: 20, is_controlled: false, is_active: true },
  { medicine_id: 21, category_id: 2, category_name: 'Antibiotics', medicine_name: 'Augmentin 1g', generic_name: 'Amoxicillin / Clavulanate', unit: 'Box', minimum_stock: 15, is_controlled: false, is_active: true },
  { medicine_id: 30, category_id: 1, category_name: 'Analgesics', medicine_name: 'Brufen 400mg', generic_name: 'Ibuprofen', unit: 'Box', minimum_stock: 15, is_controlled: false, is_active: true },
  { medicine_id: 42, category_id: 3, category_name: 'Cardiovascular', medicine_name: 'Concor 5mg', generic_name: 'Bisoprolol', unit: 'Box', minimum_stock: 20, is_controlled: false, is_active: true },
  { medicine_id: 55, category_id: 4, category_name: 'Diabetes', medicine_name: 'Insulin Lantus', generic_name: 'Insulin Glargine', unit: 'Pen', minimum_stock: 10, is_controlled: false, is_active: true },
  { medicine_id: 63, category_id: 5, category_name: 'Gastrointestinal', medicine_name: 'Antinal 200mg', generic_name: 'Nifuroxazide', unit: 'Box', minimum_stock: 18, is_controlled: false, is_active: true },
  { medicine_id: 71, category_id: 1, category_name: 'Analgesics', medicine_name: 'Zyrtec 10mg', generic_name: 'Cetirizine', unit: 'Box', minimum_stock: 15, is_controlled: false, is_active: true },
  { medicine_id: 84, category_id: 5, category_name: 'Gastrointestinal', medicine_name: 'Nexium 40mg', generic_name: 'Esomeprazole', unit: 'Box', minimum_stock: 12, is_controlled: false, is_active: true },
];

let inventory = [
  { inventory_id: 1, branch_id: 1, batch_id: 1001, medicine_id: 18, batch_number: 'P-2027-04', expiry_date: '2027-04-30', quantity: 42, reserved_quantity: 0, selling_price: 48 },
  { inventory_id: 2, branch_id: 1, batch_id: 1002, medicine_id: 21, batch_number: 'A-2026-12', expiry_date: '2026-12-20', quantity: 5, reserved_quantity: 0, selling_price: 135 },
  { inventory_id: 3, branch_id: 1, batch_id: 1003, medicine_id: 42, batch_number: 'C-2027-08', expiry_date: '2027-08-15', quantity: 28, reserved_quantity: 0, selling_price: 74 },
  { inventory_id: 4, branch_id: 1, batch_id: 1004, medicine_id: 55, batch_number: 'I-2026-11', expiry_date: '2026-11-25', quantity: 4, reserved_quantity: 0, selling_price: 410 },
  { inventory_id: 5, branch_id: 2, batch_id: 1005, medicine_id: 18, batch_number: 'P-2027-06', expiry_date: '2027-06-15', quantity: 120, reserved_quantity: 0, selling_price: 48 },
  { inventory_id: 6, branch_id: 2, batch_id: 1006, medicine_id: 21, batch_number: 'A-2027-05', expiry_date: '2027-05-10', quantity: 64, reserved_quantity: 18, selling_price: 135 },
  { inventory_id: 7, branch_id: 2, batch_id: 1007, medicine_id: 30, batch_number: 'B-2026-12', expiry_date: '2026-12-10', quantity: 3, reserved_quantity: 0, selling_price: 52 },
  { inventory_id: 8, branch_id: 2, batch_id: 1008, medicine_id: 63, batch_number: 'N-2027-09', expiry_date: '2027-09-01', quantity: 52, reserved_quantity: 0, selling_price: 36 },
  { inventory_id: 9, branch_id: 3, batch_id: 1009, medicine_id: 30, batch_number: 'B-2027-07', expiry_date: '2027-07-22', quantity: 78, reserved_quantity: 0, selling_price: 52 },
  { inventory_id: 10, branch_id: 3, batch_id: 1010, medicine_id: 71, batch_number: 'Z-2026-12', expiry_date: '2026-12-28', quantity: 9, reserved_quantity: 0, selling_price: 44 },
  { inventory_id: 11, branch_id: 3, batch_id: 1011, medicine_id: 84, batch_number: 'X-2027-10', expiry_date: '2027-10-12', quantity: 34, reserved_quantity: 0, selling_price: 195 },
];

let transfers = [
  {
    transfer_id: 101,
    source_branch_id: 2,
    source_branch_name: 'Maadi Degla',
    destination_branch_id: 1,
    destination_branch_name: 'Nasr City Main',
    requested_by_name: 'Salah',
    status: 'completed',
    notes: 'Rebalancing surplus Panadol stock.',
    requested_at: '2026-11-30T10:15:00Z',
    items: [{ batch_id: 1005, batch_number: 'P-2027-06', medicine_name: 'Panadol Extra', quantity: 25 }],
  },
  {
    transfer_id: 102,
    source_branch_id: 2,
    source_branch_name: 'Maadi Degla',
    destination_branch_id: 1,
    destination_branch_name: 'Nasr City Main',
    requested_by_name: 'Mona Adel',
    status: 'pending',
    notes: 'Nasr City running low on Augmentin 1g.',
    requested_at: '2026-12-01T14:30:00Z',
    items: [{ batch_id: 1006, batch_number: 'A-2027-05', medicine_name: 'Augmentin 1g', quantity: 18 }],
  },
];

let purchases = [
  {
    purchase_id: 201,
    branch_id: 1,
    branch_name: 'Nasr City Main',
    supplier_id: 2,
    supplier_name: 'PharmaOverseas Egypt',
    requested_by_name: 'Salah',
    status: 'pending',
    total_amount: 8200,
    notes: 'Cold-chain replenishment; current batch expired.',
    created_at: '2026-12-01T16:00:00Z',
    items: [{ medicine_id: 55, medicine_name: 'Insulin Lantus', quantity: 20, unit_cost: 410 }],
  },
  {
    purchase_id: 202,
    branch_id: 3,
    branch_name: 'Zamalek Nile',
    supplier_id: 1,
    supplier_name: 'Ibnsina Pharma',
    requested_by_name: 'Karim Nabil',
    status: 'approved',
    total_amount: 1320,
    notes: 'Seasonal allergy demand surge.',
    created_at: '2026-11-29T09:40:00Z',
    items: [{ medicine_id: 71, medicine_name: 'Zyrtec 10mg', quantity: 30, unit_cost: 44 }],
  },
];

let recommendations = [
  {
    recommendation_id: 301,
    recommendation_type: 'transfer',
    target_branch_id: 1,
    target_branch_name: 'Nasr City Main',
    source_branch_id: 2,
    source_branch_name: 'Maadi Degla',
    medicine_id: 21,
    medicine_name: 'Augmentin 1g',
    unit: 'Box',
    recommended_quantity: 20,
    estimated_daily_demand: 3.2,
    current_stock_snapshot: 5,
    confidence_score: 94,
    reason: 'Nasr City has 5 boxes left (min 15) and Maadi holds 64 boxes with valid expiry.',
    validation_notes: 'Batch A-2027-05 valid until May 2027; passes branch reserve rules.',
    agent_name: 'Agent 3 - Validation',
    status: 'pending',
    created_at: '2026-12-02T00:30:00Z',
  },
  {
    recommendation_id: 302,
    recommendation_type: 'transfer',
    target_branch_id: 2,
    target_branch_name: 'Maadi Degla',
    source_branch_id: 3,
    source_branch_name: 'Zamalek Nile',
    medicine_id: 30,
    medicine_name: 'Brufen 400mg',
    unit: 'Box',
    recommended_quantity: 24,
    estimated_daily_demand: 2.4,
    current_stock_snapshot: 3,
    confidence_score: 91,
    reason: 'Maadi is down to 3 boxes with batch B-2026-12 expiring soon; Zamalek has 78 boxes.',
    validation_notes: 'Zamalek batch B-2027-07 valid until July 2027.',
    agent_name: 'Agent 3 - Validation',
    status: 'pending',
    created_at: '2026-12-02T00:45:00Z',
  },
  {
    recommendation_id: 303,
    recommendation_type: 'purchase',
    target_branch_id: 1,
    target_branch_name: 'Nasr City Main',
    source_branch_id: null,
    source_branch_name: null,
    medicine_id: 55,
    medicine_name: 'Insulin Lantus',
    unit: 'Pen',
    recommended_quantity: 25,
    estimated_daily_demand: 1.5,
    current_stock_snapshot: 0,
    confidence_score: 97,
    reason: 'Batch I-2026-11 (4 pens) at Nasr City is expired and no other branch holds surplus.',
    validation_notes: 'Verified zero transferable stock across branches; supplier order recommended.',
    agent_name: 'Agent 3 - Validation',
    status: 'pending',
    created_at: '2026-12-02T01:10:00Z',
  },
];

let notifications = [
  { notification_id: 1, title: 'Low Stock Alert', message: 'Augmentin 1g at Nasr City Main dropped to 5 boxes.', is_read: false, created_at: '2026-12-02T01:05:00Z' },
  { notification_id: 2, title: 'New AI Recommendation', message: 'Transfer 20 boxes of Augmentin 1g from Maadi Degla.', is_read: false, created_at: '2026-12-02T01:10:00Z' },
];

let auditLogs = [
  { log_id: 1, user_name: 'Salah', action: 'TRANSFER_COMPLETED', entity_type: 'transfer', entity_id: 101, created_at: '2026-11-30T11:00:00Z' },
  { log_id: 2, user_name: 'Karim Nabil', action: 'PURCHASE_APPROVED', entity_type: 'purchase', entity_id: 202, created_at: '2026-11-29T12:20:00Z' },
  { log_id: 3, user_name: 'System', action: 'RECOMMENDATION_SUBMITTED', entity_type: 'ai_recommendation', entity_id: 303, created_at: '2026-12-02T01:10:00Z' },
];

let nextId = 500;

const branchNameOf = (id) => branches.find((b) => b.branch_id === Number(id))?.branch_name || `Branch #${id}`;
const medicineOf = (id) => medicines.find((m) => m.medicine_id === Number(id));

function daysUntil(dateString) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.ceil((new Date(dateString) - today) / (1000 * 60 * 60 * 24));
}

function enrichInv(i) {
  const med = medicineOf(i.medicine_id);
  const days = daysUntil(i.expiry_date);
  return {
    ...i,
    branch_name: branchNameOf(i.branch_id),
    medicine_name: med?.medicine_name || 'Medicine',
    generic_name: med?.generic_name || '',
    unit: med?.unit || 'Box',
    minimum_stock: med?.minimum_stock ?? 10,
    available_quantity: Math.max(0, i.quantity - (i.reserved_quantity || 0)),
    is_expired: days <= 0,
    days_until_expiry: days,
  };
}

function addLog(action, entityType, entityId, userName = 'Salah') {
  auditLogs.unshift({
    log_id: ++nextId,
    user_name: userName,
    action,
    entity_type: entityType,
    entity_id: entityId,
    created_at: new Date().toISOString(),
  });
}

export async function mockRequest(path, options = {}) {
  await delay();
  const [route, queryString] = path.split('?');
  const params = new URLSearchParams(queryString || '');
  const method = options.method || 'GET';
  const body = options.body ? JSON.parse(options.body) : {};

  if (route === '/auth/setup-status' && method === 'GET') {
    return { initialized: true, setup_required: false };
  }

  if (route === '/auth/login' && method === 'POST') {
    const found = USERS.find((u) => u.email === body.email && u.password === body.password);
    if (found) {
      return { token: `mock-token-${found.user_id}`, user: found };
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

  if (route === '/branches' && method === 'GET') {
    return branches.map((b) => {
      const rows = inventory.filter((i) => i.branch_id === b.branch_id).map(enrichInv);
      return {
        ...b,
        total_units: rows.reduce((s, r) => s + r.quantity, 0),
        medicine_lines: rows.length,
        low_stock_count: rows.filter((r) => r.available_quantity <= r.minimum_stock).length,
      };
    });
  }

  if (route === '/branches' && method === 'POST') {
    const created = {
      branch_id: ++nextId,
      branch_name: body.branch_name,
      branch_code: body.branch_code || `BR-0${branches.length + 1}`,
      address: body.address || '',
      phone: body.phone || '',
      is_active: true,
      user_count: 0,
    };
    branches = [...branches, created];
    addLog('BRANCH_CREATED', 'branch', created.branch_id);
    return created;
  }

  if (route === '/products/categories' && method === 'GET') {
    return categories;
  }

  if (route === '/products/medicines' && method === 'GET') {
    const search = (params.get('search') || '').trim().toLowerCase();
    const catId = params.get('category_id');
    return medicines.filter((m) => {
      const matchSearch = !search || m.medicine_name.toLowerCase().includes(search) || (m.generic_name || '').toLowerCase().includes(search);
      const matchCat = !catId || String(m.category_id) === String(catId);
      return matchSearch && matchCat;
    });
  }

  if (route === '/products/medicines' && method === 'POST') {
    const cat = categories.find((c) => c.category_id === Number(body.category_id));
    const created = {
      medicine_id: ++nextId,
      category_id: cat?.category_id || 1,
      category_name: cat?.category_name || 'General',
      medicine_name: body.medicine_name,
      generic_name: body.generic_name || '-',
      unit: body.unit || 'Box',
      minimum_stock: Number(body.minimum_stock || 10),
      is_controlled: false,
      is_active: true,
    };
    medicines = [...medicines, created];
    addLog('MEDICINE_CREATED', 'medicine', created.medicine_id);
    return created;
  }

  if (route === '/suppliers' && method === 'GET') {
    return suppliers;
  }

  if (route === '/inventory' && method === 'GET') {
    const branchId = params.get('branch_id');
    return inventory
      .filter((i) => !branchId || String(i.branch_id) === String(branchId))
      .map(enrichInv);
  }

  if (route === '/reports/dashboard' && method === 'GET') {
    const enriched = inventory.map(enrichInv);
    return {
      tracked_medicines: medicines.length,
      total_units: enriched.reduce((s, i) => s + i.quantity, 0),
      available_units: enriched.reduce((s, i) => s + i.available_quantity, 0),
      expired_batches_count: enriched.filter((i) => i.quantity > 0 && i.is_expired).length,
      expiring_soon_batches_count: enriched.filter((i) => i.quantity > 0 && !i.is_expired && i.days_until_expiry <= 30).length,
      pending_users: 0,
      pending_purchases: purchases.filter((p) => p.status === 'pending').length,
      pending_transfers: transfers.filter((t) => t.status === 'pending').length,
      units_sold_today: 64,
      revenue_today: 12840,
    };
  }

  if (route === '/reports/low-stock' && method === 'GET') {
    return inventory
      .map(enrichInv)
      .filter((i) => !i.is_expired && i.available_quantity <= i.minimum_stock);
  }

  if (route === '/reports/expiring-batches' && method === 'GET') {
    return inventory
      .map(enrichInv)
      .filter((i) => i.quantity > 0 && i.days_until_expiry <= 30)
      .sort((a, b) => a.days_until_expiry - b.days_until_expiry);
  }

  if (route === '/reports/sales-summary' && method === 'GET') {
    return [
      { branch_id: 1, branch_name: 'Nasr City Main', medicine_id: 18, medicine_name: 'Panadol Extra', total_units_sold: 135, avg_daily_demand: 4.5, total_revenue: 6480 },
      { branch_id: 1, branch_name: 'Nasr City Main', medicine_id: 21, medicine_name: 'Augmentin 1g', total_units_sold: 96, avg_daily_demand: 3.2, total_revenue: 12960 },
      { branch_id: 3, branch_name: 'Zamalek Nile', medicine_id: 71, medicine_name: 'Zyrtec 10mg', total_units_sold: 84, avg_daily_demand: 2.8, total_revenue: 3696 },
      { branch_id: 2, branch_name: 'Maadi Degla', medicine_id: 30, medicine_name: 'Brufen 400mg', total_units_sold: 72, avg_daily_demand: 2.4, total_revenue: 3744 },
      { branch_id: 2, branch_name: 'Maadi Degla', medicine_id: 63, medicine_name: 'Antinal 200mg', total_units_sold: 63, avg_daily_demand: 2.1, total_revenue: 2268 },
    ];
  }

  if (route === '/reports/audit-logs' && method === 'GET') {
    return auditLogs;
  }

  if (route === '/transfers' && method === 'GET') {
    return transfers;
  }

  const trDetailMatch = route.match(/^\/transfers\/(\d+)$/);
  if (trDetailMatch && method === 'GET') {
    return transfers.find((t) => t.transfer_id === Number(trDetailMatch[1]));
  }

  if (route === '/transfers' && method === 'POST') {
    const item = body.items?.[0] || {};
    const invRow = inventory.find((i) => i.batch_id === Number(item.batch_id) && i.branch_id === Number(body.source_branch_id));
    const med = invRow ? medicineOf(invRow.medicine_id) : medicines[0];
    const created = {
      transfer_id: ++nextId,
      source_branch_id: Number(body.source_branch_id),
      source_branch_name: branchNameOf(body.source_branch_id),
      destination_branch_id: Number(body.destination_branch_id),
      destination_branch_name: branchNameOf(body.destination_branch_id),
      requested_by_name: 'Salah',
      status: 'pending',
      notes: body.notes || '',
      requested_at: new Date().toISOString(),
      items: [{ batch_id: Number(item.batch_id), batch_number: invRow?.batch_number || 'BATCH', medicine_name: med?.medicine_name || 'Medicine', quantity: Number(item.quantity || 1) }],
    };
    if (invRow) invRow.reserved_quantity += Number(item.quantity || 0);
    transfers = [created, ...transfers];
    addLog('TRANSFER_CREATED', 'transfer', created.transfer_id);
    return created;
  }

  const trActionMatch = route.match(/^\/transfers\/(\d+)\/(approve|reject|cancel|dispatch|complete)$/);
  if (trActionMatch && method === 'PATCH') {
    const tr = transfers.find((t) => t.transfer_id === Number(trActionMatch[1]));
    const action = trActionMatch[2];
    if (!tr) throw new Error('Transfer not found');
    if (action === 'approve') tr.status = 'approved';
    if (action === 'reject') tr.status = 'rejected';
    if (action === 'cancel') tr.status = 'cancelled';
    if (action === 'dispatch') tr.status = 'in_transit';
    if (action === 'complete') tr.status = 'completed';
    addLog(`TRANSFER_${tr.status.toUpperCase()}`, 'transfer', tr.transfer_id);
    return tr;
  }

  if (route === '/purchases' && method === 'GET') {
    return purchases;
  }

  const puDetailMatch = route.match(/^\/purchases\/(\d+)$/);
  if (puDetailMatch && method === 'GET') {
    return purchases.find((p) => p.purchase_id === Number(puDetailMatch[1]));
  }

  if (route === '/purchases' && method === 'POST') {
    const item = body.items?.[0] || {};
    const med = medicineOf(item.medicine_id);
    const sup = suppliers.find((s) => s.supplier_id === Number(body.supplier_id)) || suppliers[0];
    const qty = Number(item.quantity || 1);
    const unitCost = Number(item.unit_cost || 50);
    const created = {
      purchase_id: ++nextId,
      branch_id: Number(body.branch_id || 1),
      branch_name: branchNameOf(body.branch_id || 1),
      supplier_id: sup.supplier_id,
      supplier_name: sup.supplier_name,
      requested_by_name: 'Salah',
      status: 'pending',
      total_amount: qty * unitCost,
      notes: body.notes || '',
      created_at: new Date().toISOString(),
      items: [{ medicine_id: Number(item.medicine_id), medicine_name: med?.medicine_name || 'Medicine', quantity: qty, unit_cost: unitCost }],
    };
    purchases = [created, ...purchases];
    addLog('PURCHASE_CREATED', 'purchase', created.purchase_id);
    return created;
  }

  const puActionMatch = route.match(/^\/purchases\/(\d+)\/(approve|reject|cancel)$/);
  if (puActionMatch && method === 'PATCH') {
    const pu = purchases.find((p) => p.purchase_id === Number(puActionMatch[1]));
    const action = puActionMatch[2];
    if (!pu) throw new Error('Purchase not found');
    pu.status = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'cancelled';
    addLog(`PURCHASE_${pu.status.toUpperCase()}`, 'purchase', pu.purchase_id);
    return pu;
  }

  if (route === '/recommendations' && method === 'GET') {
    return recommendations;
  }

  const recApproveMatch = route.match(/^\/recommendations\/(\d+)\/(approve|reject)$/);
  if (recApproveMatch && method === 'PATCH') {
    const rec = recommendations.find((r) => r.recommendation_id === Number(recApproveMatch[1]));
    const action = recApproveMatch[2];
    if (!rec) throw new Error('Recommendation not found');
    rec.status = action === 'approve' ? 'executed' : 'rejected';
    addLog(`RECOMMENDATION_${rec.status.toUpperCase()}`, 'ai_recommendation', rec.recommendation_id);
    return rec;
  }

  if (route === '/notifications' && method === 'GET') {
    return notifications;
  }

  const notifReadMatch = route.match(/^\/notifications\/(\d+)\/read$/);
  if (notifReadMatch && method === 'PATCH') {
    const n = notifications.find((x) => x.notification_id === Number(notifReadMatch[1]));
    if (n) n.is_read = true;
    return n;
  }

  if (route === '/chatbot/ask' && method === 'POST') {
    const q = (body.question || '').toLowerCase();
    if (q.includes('low') || q.includes('نواقص')) {
      const low = inventory.map(enrichInv).filter((i) => !i.is_expired && i.available_quantity <= i.minimum_stock);
      return { intent: 'low_stock', answer: `Found ${low.length} low-stock item(s): ${low.map((i) => `${i.medicine_name} (${i.branch_name}: ${i.available_quantity})`).join(', ')}.` };
    }
    if (q.includes('expir') || q.includes('صلاحية')) {
      const exp = inventory.map(enrichInv).filter((i) => i.days_until_expiry <= 30);
      return { intent: 'expiring_batches', answer: `Found ${exp.length} expiring or expired batch(es): ${exp.map((i) => `${i.medicine_name} [${i.batch_number}]`).join(', ')}.` };
    }
    if (q.includes('recommend') || q.includes('توصي')) {
      const pending = recommendations.filter((r) => r.status === 'pending');
      return { intent: 'recommendations', answer: `There are ${pending.length} pending AI recommendations awaiting approval.` };
    }
    return {
      intent: 'dashboard',
      answer: `Current stock has ${inventory.reduce((s, i) => s + i.quantity, 0)} total units across ${branches.length} branches, with ${recommendations.filter((r) => r.status === 'pending').length} pending AI recommendations.`,
    };
  }

  throw new Error(`Mock not implemented: ${method} ${route}`);
}
