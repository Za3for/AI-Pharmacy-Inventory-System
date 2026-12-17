import { apiRequest } from './apiClient';
import { canApprove, canManageAdmin, clearSession, getToken, getUser } from './authStore';
import { getInventory } from './inventoryApi';

const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

const normalizeArray = (data) => (Array.isArray(data) ? data : data?.items || []);

const normalizeAction = (action) => (action === 'approve' || action === 'approved' ? 'approve' : 'reject');

export const getDashboardSummary = async () => {
  if (USE_MOCK) return apiRequest('/dashboard/summary');

  const [stats, lowStock, expiring, pendingRecs] = await Promise.all([
    apiRequest('/reports/dashboard'),
    apiRequest('/reports/low-stock').catch(() => []),
    apiRequest('/reports/expiring-batches?days=30').catch(() => []),
    apiRequest('/recommendations?status=pending').catch(() => []),
  ]);

  return {
    kpis: {
      todaySalesEgp: Number(stats?.revenue_today || 0),
      todayUnitsSold: Number(stats?.units_sold_today || 0),
      totalUnits: Number(stats?.total_units || 0),
      totalMedicines: Number(stats?.tracked_medicines || 0),
      lowStockAlerts: normalizeArray(lowStock).length,
      expiringSoon: Number(stats?.expiring_soon_batches_count ?? normalizeArray(expiring).length),
      pendingRecommendations: normalizeArray(pendingRecs).length,
      pendingTransfers: Number(stats?.pending_transfers || 0),
      pendingPurchases: Number(stats?.pending_purchases || 0),
      pendingOperations: Number(stats?.pending_transfers || 0) + Number(stats?.pending_purchases || 0),
    },
  };
};

export const getBranches = async () => {
  const data = await apiRequest('/branches');
  if (USE_MOCK) return data;

  const items = normalizeArray(data).map((b) => ({
    id: b.branch_id,
    name: b.branch_name,
    code: b.branch_code,
    city: b.address || 'Egypt',
    address: b.address || '—',
    managerName: b.manager_name || 'Branch Manager',
    phone: b.phone || '—',
    userCount: Number(b.user_count || 0),
    totalUnits: Number(b.total_units || 0),
    batchCount: Number(b.batch_count || 0),
    lowStockCount: Number(b.low_stock_count || 0),
    status: b.is_active ? 'active' : 'inactive',
    tax_registration_no: b.tax_registration_no || '',
    gln_code: b.gln_code || '',
    eta_pos_serial: b.eta_pos_serial || '',
  }));
  return { items };
};

export const createBranch = async (payload) => {
  if (USE_MOCK) return apiRequest('/branches', { method: 'POST', body: JSON.stringify(payload) });

  return apiRequest('/branches', {
    method: 'POST',
    body: JSON.stringify({
      branch_name: payload.name,
      branch_code: payload.code || `BR-${Date.now().toString().slice(-4)}`,
      address: payload.address || payload.city || '',
      phone: payload.phone || '',
      ...(payload.tax_registration_no ? { tax_registration_no: String(payload.tax_registration_no).trim() } : {}),
      ...(payload.gln_code ? { gln_code: String(payload.gln_code).trim() } : {}),
      ...(payload.eta_pos_serial ? { eta_pos_serial: String(payload.eta_pos_serial).trim() } : {}),
    }),
  });
};

export const updateBranch = async (id, payload) =>
  apiRequest(`/branches/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      branch_name: String(payload.name || '').trim(),
      branch_code: String(payload.code || '').trim().toUpperCase(),
      address: String(payload.address || '').trim(),
      phone: String(payload.phone || '').trim(),
      ...(payload.tax_registration_no !== undefined ? { tax_registration_no: String(payload.tax_registration_no || '').trim() } : {}),
      ...(payload.gln_code !== undefined ? { gln_code: String(payload.gln_code || '').trim() } : {}),
      ...(payload.eta_pos_serial !== undefined ? { eta_pos_serial: String(payload.eta_pos_serial || '').trim() } : {}),
    }),
  });

export const updateBranchStatus = async (id, isActive) =>
  apiRequest(`/branches/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ is_active: Boolean(isActive) }),
  });

export const deleteBranch = async (id) =>
  apiRequest(`/branches/${id}`, {
    method: 'DELETE',
  });

export const lookupBarcode = async (code) => {
  const clean = encodeURIComponent(String(code || '').trim());
  if (!clean) return null;
  return apiRequest(`/products/barcode/${clean}`);
};

let _medMetaCache = { ts: 0, scopeKey: '', rawCats: null, rawInv: null, rawSales: null };
const MED_META_TTL_MS = 60_000;

export const getMedicines = async (params = {}) => {
  if (USE_MOCK) {
    const query = new URLSearchParams(params).toString();
    return apiRequest(`/medicines${query ? `?${query}` : ''}`);
  }

  const currentUser = getUser();
  const userRole = currentUser?.role || '';
  const scopeKey = `${getToken() || 'anon'}|${currentUser?.id || currentUser?.userId || ''}|${currentUser?.branchId || ''}|${userRole}`;
  const canReadSalesPrice = ['admin', 'central_management', 'system_admin', 'manager', 'branch_manager', 'pharmacist'].includes(userRole);
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.max(1, Math.min(500, Number(params.limit || 20)));
  const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (params.search) qs.set('search', String(params.search));
  if (params.category) qs.set('category_name', String(params.category));

  const now = Date.now();
  const cacheValid =
    !params.forceRefresh &&
    _medMetaCache.rawCats !== null &&
    _medMetaCache.scopeKey === scopeKey &&
    now - _medMetaCache.ts < MED_META_TTL_MS;

  const [medPayload, rawCats, rawInv, rawSales] = await Promise.all([
    apiRequest(`/products/medicines?${qs.toString()}`, { raw: true }),
    cacheValid ? Promise.resolve(_medMetaCache.rawCats) : apiRequest('/products/categories').catch(() => []),
    cacheValid ? Promise.resolve(_medMetaCache.rawInv) : apiRequest('/inventory?page=1&limit=500').catch(() => []),
    cacheValid
      ? Promise.resolve(_medMetaCache.rawSales)
      : canReadSalesPrice
        ? apiRequest('/sales?type=sale&limit=200').catch(() => [])
        : Promise.resolve([]),
  ]);

  if (!cacheValid) {
    _medMetaCache = { ts: now, scopeKey, rawCats, rawInv, rawSales };
  }

  const rawMeds = medPayload?.data ?? medPayload;
  const serverPagination = medPayload?.pagination || null;

  const stockMap = new Map();
  for (const inv of normalizeArray(rawInv)) {
    const medId = inv.medicine_id;
    if (!medId) continue;
    const entry = stockMap.get(medId) || { totalStock: 0, branches: new Set(), unitPrice: 0 };
    entry.totalStock += Number(inv.available_quantity ?? inv.quantity ?? 0);
    if (inv.branch_id) entry.branches.add(inv.branch_id);
    const invPrice = Number(inv.selling_price || inv.unit_price || 0);
    if (invPrice > 0 && entry.unitPrice === 0) entry.unitPrice = invPrice;
    stockMap.set(medId, entry);
  }

  for (const s of normalizeArray(rawSales)) {
    const medId = s.medicine_id;
    if (!medId) continue;
    const price = Number(s.selling_price || 0);
    if (price > 0) {
      const entry = stockMap.get(medId) || { totalStock: 0, branches: new Set(), unitPrice: 0 };
      if (entry.unitPrice === 0) entry.unitPrice = price;
      stockMap.set(medId, entry);
    }
  }

  const categories = normalizeArray(rawCats).map((c) => c.category_name || c.name).filter(Boolean);
  const items = normalizeArray(rawMeds).map((m) => {
    const stockInfo = stockMap.get(m.medicine_id);
    const medPrice = Number(m.unit_price || m.selling_price || 0);
    return {
      id: m.medicine_id,
      name: m.medicine_name,
      genericName: m.generic_name || '—',
      category: m.category_name || 'General',
      categoryId: m.category_id,
      unit: m.unit || 'Box',
      minThreshold: Number(m.minimum_stock || 0),
      removalDaysBeforeExpiry: Number(m.removal_days_before_expiry || 0),
      barcode: m.barcode || '',
      manufacturer: m.manufacturer || '',
      unitPrice: medPrice > 0 ? medPrice : (stockInfo?.unitPrice || 0),
      totalStock: stockInfo?.totalStock ?? 0,
      branchCount: stockInfo?.branches?.size ?? 0,
    };
  });

  const total = serverPagination?.total ?? items.length;
  const totalPages = serverPagination?.totalPages ?? Math.max(1, Math.ceil(total / limit));

  return {
    items,
    categories,
    pagination: { page: serverPagination?.page ?? page, totalPages, total },
  };
};

export const createMedicine = async (payload) => {
  if (USE_MOCK) return apiRequest('/medicines', { method: 'POST', body: JSON.stringify(payload) });

  const cats = normalizeArray(await apiRequest('/products/categories').catch(() => []));
  const matchedCat =
    cats.find((c) => c.category_name?.toLowerCase() === String(payload.category || '').trim().toLowerCase()) ||
    cats[0];
  const name = String(payload.name || '').trim();
  const generic = String(payload.genericName || name).trim();
  const parsedMin = Number(payload.minThreshold);

  return apiRequest('/products/medicines', {
    method: 'POST',
    body: JSON.stringify({
      medicine_name: name,
      generic_name: generic || null,
      category_id: matchedCat?.category_id ?? null,
      unit: String(payload.unit || 'Box').trim() || 'Box',
      minimum_stock: Number.isFinite(parsedMin) && parsedMin >= 0 ? Math.trunc(parsedMin) : 10,
    }),
  });
};

export const updateMedicine = async (id, payload) => {
  const cats = normalizeArray(await apiRequest('/products/categories').catch(() => []));
  const matchedCat = payload.category
    ? cats.find((c) => c.category_name?.toLowerCase() === String(payload.category).trim().toLowerCase())
    : null;
  const parsedMin = Number(payload.minThreshold);

  return apiRequest(`/products/medicines/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      medicine_name: String(payload.name || '').trim(),
      generic_name: String(payload.genericName || '').trim() || null,
      ...(matchedCat ? { category_id: matchedCat.category_id } : {}),
      unit: String(payload.unit || 'Box').trim() || 'Box',
      minimum_stock: Number.isFinite(parsedMin) && parsedMin >= 0 ? Math.trunc(parsedMin) : 10,
      ...(payload.removalDaysBeforeExpiry !== undefined
        ? { removal_days_before_expiry: Math.max(0, Math.min(365, Math.trunc(Number(payload.removalDaysBeforeExpiry) || 0))) }
        : {}),
      ...(payload.barcode !== undefined ? { barcode: String(payload.barcode || '').trim() || null } : {}),
      ...(payload.manufacturer !== undefined ? { manufacturer: String(payload.manufacturer || '').trim() || null } : {}),
    }),
  });
};

export const getAlerts = async () => {
  if (USE_MOCK) return apiRequest('/alerts');

  const [rawLow, rawExp] = await Promise.all([
    apiRequest('/reports/low-stock').catch(() => []),
    apiRequest('/reports/expiring-batches?days=30&include_expired=true').catch(() => []),
  ]);

  const lowStock = normalizeArray(rawLow).map((item) => ({
    branchId: item.branch_id,
    branchName: item.branch_name,
    medicineId: item.medicine_id,
    medicineName: item.medicine_name,
    batchNumber: item.batch_number || 'ALL',
    quantity: Number(item.usable_available_quantity ?? item.available_quantity ?? item.total_quantity ?? item.quantity ?? 0),
    minThreshold: Number(item.minimum_stock ?? 0),
    avgDailyDemand: Number(item.avg_daily_demand || 0),
  }));

  const now = new Date();
  const allExpRows = normalizeArray(rawExp).map((item) => {
    const expStr = String(item.expiry_date || '').slice(0, 10);
    const daysLeft = item.days_until_expiry ?? Math.ceil((new Date(expStr) - now) / 86400000);
    return {
      branchId: item.branch_id,
      branchName: item.branch_name,
      medicineId: item.medicine_id,
      medicineName: item.medicine_name,
      batchNumber: item.batch_number,
      expiryDate: expStr,
      quantity: Number(item.quantity || 0),
      daysToExpiry: Number(daysLeft),
    };
  });
  const expiredFromInv = allExpRows.filter((item) => item.daysToExpiry <= 0);
  const expiringSoon = allExpRows.filter((item) => item.daysToExpiry > 0);

  const expiringBatches = [...expiredFromInv, ...expiringSoon];
  return {
    summary: {
      lowStockCount: lowStock.length,
      expiringCount: expiringSoon.length,
      expiredCount: expiredFromInv.length,
    },
    lowStock,
    expiringBatches,
  };
};

export const getTransfers = async () => {
  const data = await apiRequest('/transfers');
  if (USE_MOCK) return data;

  return {
    items: normalizeArray(data).map((t) => ({
      id: t.transfer_id,
      medicineId: t.medicine_id,
      medicineName: t.medicine_name || `Transfer #${t.transfer_id}`,
      batchNumber: t.batch_number || '',
      fromBranchId: t.source_branch_id,
      fromBranchName: t.source_branch_name,
      toBranchId: t.destination_branch_id,
      toBranchName: t.destination_branch_name,
      quantity: Number(t.total_quantity ?? t.quantity ?? 0),
      status: t.status,
      requestedBy: t.requested_by_name || 'Staff',
      createdAt: t.requested_at || t.created_at,
      notes: t.notes || '',
    })),
  };
};

export const createTransfer = (payload) => {
  if (USE_MOCK) return apiRequest('/transfers', { method: 'POST', body: JSON.stringify(payload) });

  const items =
    Array.isArray(payload.items) && payload.items.length > 0
      ? payload.items.map((it) => ({
          batch_id: Number(it.batch_id ?? it.batchId),
          quantity: Number(it.quantity),
        }))
      : [{ batch_id: Number(payload.batchId), quantity: Number(payload.quantity) }];

  return apiRequest('/transfers', {
    method: 'POST',
    body: JSON.stringify({
      source_branch_id: Number(payload.fromBranchId),
      destination_branch_id: Number(payload.toBranchId),
      notes: payload.notes || '',
      items,
    }),
  });
};

export const decideTransfer = (id, action, actor) => {
  if (USE_MOCK) {
    return apiRequest(`/transfers/${id}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ action, actor }),
    });
  }
  const verb = normalizeAction(action);
  return apiRequest(`/transfers/${id}/${verb}`, {
    method: 'PATCH',
    body: JSON.stringify({ notes: actor ? `Reviewed by ${actor}` : undefined }),
  });
};

export const getPurchases = async () => {
  const data = await apiRequest('/purchases');
  if (USE_MOCK) return data;

  return {
    items: normalizeArray(data).map((p) => ({
      id: p.purchase_id,
      medicineId: p.medicine_id,
      medicineName: p.medicine_name || `Purchase #${p.purchase_id}`,
      branchId: p.branch_id,
      branchName: p.branch_name,
      supplier: p.supplier_name,
      quantity: Number(p.total_quantity ?? p.quantity ?? 0),
      estimatedCostEgp: Number(p.total_amount || 0),
      status: p.status,
      requestedBy: p.requested_by_name || 'Staff',
      createdAt: p.created_at,
      notes: p.notes || '',
    })),
  };
};

export const getSuppliers = async () => {
  const data = await apiRequest('/suppliers');
  if (USE_MOCK) return data;
  return {
    items: normalizeArray(data).map((s) => ({
      id: s.supplier_id,
      name: s.supplier_name,
      contactPerson: s.contact_person || '',
      phone: s.phone || '',
      email: s.email || '',
      address: s.address || '',
      status: s.is_active === false || s.is_active === 0 ? 'inactive' : 'active',
      createdAt: s.created_at,
    })),
  };
};

export const createSupplier = async (payload) =>
  apiRequest('/suppliers', {
    method: 'POST',
    body: JSON.stringify({
      supplier_name: String(payload.name || '').trim(),
      contact_person: String(payload.contactPerson || '').trim() || null,
      phone: String(payload.phone || '').trim() || null,
      email: String(payload.email || '').trim() || null,
      address: String(payload.address || '').trim() || null,
    }),
  });

export const updateSupplier = async (id, payload) =>
  apiRequest(`/suppliers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      supplier_name: String(payload.name || '').trim(),
      contact_person: String(payload.contactPerson || '').trim() || null,
      phone: String(payload.phone || '').trim() || null,
      email: String(payload.email || '').trim() || null,
      address: String(payload.address || '').trim() || null,
    }),
  });

export const updateSupplierStatus = async (id, isActive) =>
  apiRequest(`/suppliers/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ is_active: Boolean(isActive) }),
  });

export const createPurchase = async (payload) => {
  if (USE_MOCK) return apiRequest('/purchases', { method: 'POST', body: JSON.stringify(payload) });

  let supplierId = Number(payload.supplierId || 0);
  if (!supplierId) {
    const suppliers = normalizeArray(await apiRequest('/suppliers').catch(() => []));
    const wanted = String(payload.supplier || '').trim().toLowerCase();
    const matchedSup = wanted
      ? suppliers.find((s) => String(s.supplier_name || '').trim().toLowerCase() === wanted)
      : null;
    if (!matchedSup) {
      throw new Error('Please select a valid supplier from the list.');
    }
    supplierId = Number(matchedSup.supplier_id);
  }

  const items =
    Array.isArray(payload.items) && payload.items.length > 0
      ? payload.items.map((it) => ({
          medicine_id: Number(it.medicine_id ?? it.medicineId),
          quantity: Number(it.quantity),
          unit_cost: Number(it.unit_cost ?? it.unitCost ?? 50),
        }))
      : [
          {
            medicine_id: Number(payload.medicineId),
            quantity: Number(payload.quantity),
            unit_cost: Number(payload.unitCost || 50),
          },
        ];

  return apiRequest('/purchases', {
    method: 'POST',
    body: JSON.stringify({
      branch_id: Number(payload.branchId),
      supplier_id: supplierId,
      notes: payload.notes || '',
      items,
    }),
  });
};

export const getPurchaseById = async (purchaseId) => {
  const po = await apiRequest(`/purchases/${purchaseId}`);
  return po?.data || po;
};

export const decidePurchase = (id, action, actor) => {
  if (USE_MOCK) {
    return apiRequest(`/purchases/${id}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ action, actor }),
    });
  }
  const verb = normalizeAction(action);
  return apiRequest(`/purchases/${id}/${verb}`, {
    method: 'PATCH',
    body: JSON.stringify({ notes: actor ? `Reviewed by ${actor}` : undefined }),
  });
};

export const getRecommendations = async () => {
  const data = await apiRequest('/recommendations');
  if (USE_MOCK) return data;

  return {
    items: normalizeArray(data).map((r) => ({
      id: r.recommendation_id,
      type: r.recommendation_type,
      medicineId: r.medicine_id,
      medicineName: r.medicine_name,
      fromBranchId: r.source_branch_id,
      fromBranchName: r.source_branch_name || 'External Supplier',
      toBranchId: r.target_branch_id,
      toBranchName: r.target_branch_name,
      suggestedQty: Number(r.recommended_quantity || 0),
      currentStockSnapshot: r.current_stock_snapshot != null ? Number(r.current_stock_snapshot) : null,
      avgDailyDemand: Number(r.estimated_daily_demand || 0),
      daysOfCover: r.estimated_daily_demand > 0 ? Math.round(Number(r.recommended_quantity || 0) / Number(r.estimated_daily_demand)) : null,
      confidence: Number(r.confidence_score || 0) > 1 ? Number(r.confidence_score) / 100 : Number(r.confidence_score || 0.85),
      reason: r.reason || '',
      status: r.status,
      agentName: r.agent_name,
      createdAt: r.created_at,
      agentNotes: {
        monitoring: `Current stock snapshot: ${r.current_stock_snapshot ?? 'N/A'} units (Avg demand: ${Number(r.estimated_daily_demand || 0)}/day).`,
        decision: r.reason || `${r.recommendation_type === 'transfer' ? 'Transfer' : 'Purchase'} ${r.recommended_quantity} units for ${r.target_branch_name}.`,
        validation: r.validation_notes || `Validated by ${r.agent_name || 'AI Validation Agent'}.`,
      },
    })),
  };
};

export const decideRecommendation = (id, action, actor, rejectionReason = null) => {
  if (USE_MOCK) {
    return apiRequest(`/recommendations/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ action, actor, ...(rejectionReason ? { rejection_reason: rejectionReason } : {}) }),
    });
  }
  const verb = normalizeAction(action);
  return apiRequest(`/recommendations/${id}/${verb}`, {
    method: 'PATCH',
    body: JSON.stringify({
      notes: actor ? `Reviewed by ${actor}` : undefined,
      ...(rejectionReason ? { rejection_reason: rejectionReason } : {}),
    }),
  });
};

export const getReportsOverview = async () => {
  if (USE_MOCK) return apiRequest('/reports/overview');

  const role = getUser()?.role || '';
  const canViewSales = ['admin', 'manager', 'pharmacist', 'central_management', 'system_admin', 'branch_manager'].includes(role);
  const canViewFinancialSummary = canApprove(getUser());

  const isAdminUser = canManageAdmin(getUser());
  const [inv, salesRows, rawSales, auditRows, branchRows, valuationRes] = await Promise.all([
    getInventory({ page: 1, limit: 200 }).catch(() => ({ items: [] })),
    canViewFinancialSummary ? apiRequest('/reports/sales-summary').catch(() => []) : Promise.resolve([]),
    canViewSales ? apiRequest('/sales?type=sale&limit=100').catch(() => []) : Promise.resolve([]),
    isAdminUser
      ? apiRequest('/reports/audit-logs?limit=200').catch(() => [])
      : Promise.resolve([]),
    isAdminUser
      ? apiRequest('/branches').catch(() => [])
      : Promise.resolve([]),
    canViewFinancialSummary
      ? apiRequest('/reports/valuation').catch(() => null)
      : Promise.resolve(null),
  ]);

  const byBranch = new Map();
  for (const b of normalizeArray(branchRows)) {
    if (b.is_active !== false && b.is_active !== 0 && b.branch_name) {
      byBranch.set(b.branch_name, 0);
    }
  }
  const valuationBranches =
    valuationRes?.by_branch ||
    valuationRes?.data?.by_branch ||
    valuationRes?.branches ||
    valuationRes?.data?.branches ||
    [];
  if (Array.isArray(valuationBranches) && valuationBranches.length > 0) {
    for (const vb of valuationBranches) {
      const name = vb.branch_name || vb.branchName;
      if (name) {
        byBranch.set(name, Number(vb.total_units ?? vb.totalUnits ?? 0));
      }
    }
  }
  const byMed = new Map();
  for (const row of inv.items || []) {
    if (!Array.isArray(valuationBranches) || valuationBranches.length === 0) {
      byBranch.set(row.branchName, (byBranch.get(row.branchName) || 0) + row.quantity);
    }
    const existing = byMed.get(row.medicineId) || {
      medicineId: row.medicineId,
      name: row.medicineName,
      dailyDemand: row.avgDailyDemand || 1.5,
      currentStock: 0,
    };
    existing.currentStock += row.quantity;
    byMed.set(row.medicineId, existing);
  }

  const branchStock = Array.from(byBranch.entries()).map(([branchName, units]) => ({ branchName, units }));
  const demandByMedicine = Array.from(byMed.values()).sort((a, b) => b.currentStock - a.currentStock).slice(0, 6);

  const toLocalDateKey = (iso) => {
    if (!iso) return 'Today';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10) || 'Today';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const dayMap = new Map();
  const recentSales = normalizeArray(rawSales).map((s) => {
    const day = toLocalDateKey(s.created_at);
    const qty = Number(s.quantity || 0);
    const total = Number(s.line_total ?? qty * Number(s.selling_price || 0));
    const entry = dayMap.get(day) || { label: day, revenueEgp: 0, units: 0 };
    entry.revenueEgp += total;
    entry.units += qty;
    dayMap.set(day, entry);
    return {
      id: s.movement_id,
      medicineName: s.medicine_name,
      branchName: s.branch_name,
      batchNumber: s.batch_number,
      quantity: qty,
      unitPrice: Number(s.selling_price || 0),
      totalPrice: total,
      soldBy: s.performed_by_name || 'Staff',
      createdAt: s.created_at,
    };
  });

  const salesByDay = Array.from(dayMap.values()).sort((a, b) => a.label.localeCompare(b.label)).slice(-7);
  const medAggMap = new Map();
  for (const s of normalizeArray(salesRows)) {
    const key = String(s.medicine_name || `Med ${s.medicine_id || ''}`).trim();
    const prev = medAggMap.get(key) || { label: key, revenueEgp: 0, units: 0 };
    prev.revenueEgp += Number(s.total_revenue || 0);
    prev.units += Number(s.total_units_sold || 0);
    medAggMap.set(key, prev);
  }
  const salesByMedicine = Array.from(medAggMap.values())
    .sort((a, b) => b.revenueEgp - a.revenueEgp)
    .slice(0, 6);

  const monthlyTrend = salesByMedicine.map((m) => ({
    month: m.label,
    salesUnits: m.units,
  }));

  const auditLogs = normalizeArray(auditRows).map((a) => ({
    id: a.log_id,
    actor: a.user_name || a.actor_name || 'System',
    action: `${a.action} ${a.entity_type || ''}`.trim(),
    target: a.entity_id ? `#${a.entity_id}` : '',
    timestamp: a.created_at,
  }));

  return { branchStock, monthlyTrend, salesByDay, salesByMedicine, recentSales, demandByMedicine, auditLogs };
};

export const askChatbot = async (question, branchId = null, history = []) => {
  if (USE_MOCK) {
    return apiRequest('/chat/ask', {
      method: 'POST',
      body: JSON.stringify({ question, history }),
    });
  }

  const data = await apiRequest('/chatbot/ask', {
    method: 'POST',
    body: JSON.stringify({
      question,
      history: Array.isArray(history) ? history.slice(-10) : [],
      ...(branchId ? { branch_id: Number(branchId) } : {}),
    }),
  });
  return {
    ...data,
    reply: data?.answer ?? data?.reply ?? 'No response returned.',
  };
};

export const askChatbotStream = async (
  question,
  branchId = null,
  history = [],
  { onStatus, onChunk, signal } = {},
) => {
  if (USE_MOCK) {
    const res = await askChatbot(question, branchId, history);
    onChunk?.(res.reply);
    return res;
  }

  const baseUrl = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || '';
  const token = getToken();
  const response = await fetch(`${baseUrl}/chatbot/ask-stream`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      question,
      history: Array.isArray(history) ? history.slice(-10) : [],
      ...(branchId ? { branch_id: Number(branchId) } : {}),
    }),
  });

  if (response.status === 401) {
    clearSession();
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.location.assign('/login');
    }
    throw new Error('Session expired. Please sign in again.');
  }

  if (response.status >= 400 && response.status < 500) {
    const errPayload = await response.json().catch(() => null);
    throw new Error(errPayload?.message || `Request failed (${response.status})`);
  }

  if (!response.ok || !response.body) {
    const fallback = await askChatbot(question, branchId, history);
    onChunk?.(fallback.reply);
    return fallback;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let assembled = '';
  let finalMeta = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() || '';

    for (const frame of frames) {
      const lines = frame.split(/\r?\n/);
      let eventName = 'message';
      const dataLines = [];
      for (const l of lines) {
        if (l.startsWith('event:')) eventName = l.slice(6).trim();
        else if (l.startsWith('data:')) dataLines.push(l.slice(5).trim());
      }
      const dataStr = dataLines.join('\n');
      if (!dataStr) continue;
      let parsed;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }
      if (eventName === 'status') {
        onStatus?.(parsed);
      } else if (eventName === 'chunk' && typeof parsed.text === 'string') {
        assembled += parsed.text;
        onChunk?.(assembled);
      } else if (eventName === 'done') {
        finalMeta = parsed;
      } else if (eventName === 'error') {
        throw new Error(parsed.message || 'Chatbot stream failed');
      }
    }
  }

  const reply = finalMeta?.answer ?? assembled ?? 'No response returned.';
  return {
    ...(finalMeta || {}),
    reply,
  };
};

export const executeChatbotAction = async (actionType, payload) => {
  return apiRequest('/chatbot/execute-action', {
    method: 'POST',
    body: JSON.stringify({ action_type: actionType, payload }),
  });
};

export const getUsers = async () => {
  const data = await apiRequest('/users');
  return { items: normalizeArray(data) };
};

export const getRoles = async () => {
  const data = await apiRequest('/roles');
  return { items: normalizeArray(data) };
};

export const createUser = (payload) =>
  apiRequest('/users', {
    method: 'POST',
    body: JSON.stringify({
      full_name: payload.fullName,
      email: payload.email,
      password: payload.password,
      role_id: Number(payload.roleId),
      ...(payload.branchId ? { branch_id: Number(payload.branchId) } : { branch_id: null }),
    }),
  });

export const approveUser = (id) => apiRequest(`/users/${id}/approve`, { method: 'PATCH' });
export const rejectUser = (id) => apiRequest(`/users/${id}/reject`, { method: 'PATCH' });

export const updateUserStatus = (id, account_status) =>
  apiRequest(`/users/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ account_status }),
  });

export const updateUserRole = (id, role_id) =>
  apiRequest(`/users/${id}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role_id: Number(role_id) }),
  });

export const updateUserBranch = (id, branch_id) =>
  apiRequest(`/users/${id}/branch`, {
    method: 'PATCH',
    body: JSON.stringify({ branch_id: branch_id ? Number(branch_id) : null }),
  });

export const createBatch = (payload) =>
  apiRequest('/products/batches', {
    method: 'POST',
    body: JSON.stringify({
      medicineId: Number(payload.medicineId),
      branchId: Number(payload.branchId),
      batchNumber: payload.batchNumber,
      expiryDate: payload.expiryDate,
      quantity: Number(payload.quantity),
      purchasePrice: Number(payload.purchasePrice || 25),
      sellingPrice: Number(payload.sellingPrice || 40),
    }),
  });

export const sendRecommendationToAdmin = (id, notes = '') =>
  apiRequest(`/recommendations/${id}/send-to-admin`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });

export const reportBranchShortage = (payload) =>
  apiRequest('/recommendations/report-shortage', {
    method: 'POST',
    body: JSON.stringify({
      medicine_id: Number(payload.medicineId),
      recommended_quantity: Number(payload.quantity),
      notes: payload.notes || '',
    }),
  });

export const getNotifications = async () => {
  const data = await apiRequest('/notifications');
  return { items: normalizeArray(data) };
};

const toCairoOrLocalDateKey = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value || '').slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const getTodaySales = async () => {
  if (USE_MOCK) return { items: [] };
  const now = new Date();
  const fromUtc = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const toUtc = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const localToday = toCairoOrLocalDateKey(now);
  const data = await apiRequest(`/sales?type=sale&from=${fromUtc}&to=${toUtc}&limit=50`).catch(() => []);
  return {
    items: normalizeArray(data)
      .filter((s) => toCairoOrLocalDateKey(s.created_at) === localToday)
      .map((s) => ({
        id: s.movement_id,
        medicineName: s.medicine_name,
        branchName: s.branch_name,
        batchNumber: s.batch_number,
        unit: s.unit || 'Box',
        quantity: Number(s.quantity || 0),
        unitPrice: Number(s.selling_price || 0),
        totalPrice: Number(s.line_total ?? Number(s.quantity || 0) * Number(s.selling_price || 0)),
        soldBy: s.performed_by_name || 'Staff',
        createdAt: s.created_at,
      })),
  };
};

export const getSalesAnalytics = async () => {
  if (USE_MOCK) {
    return {
      periods: {},
      topBranches: [],
    };
  }

  const canViewBranches = canManageAdmin(getUser()) || ['manager', 'branch_manager'].includes(getUser()?.role);
  const canViewSummary = canApprove(getUser());
  const [rawSales, rawReturns, summaryRows, rawBranches] = await Promise.all([
    apiRequest('/sales?type=sale&limit=500'),
    apiRequest('/sales?type=return&limit=500').catch(() => []),
    canViewSummary ? apiRequest('/reports/sales-summary?days=365').catch(() => []) : Promise.resolve([]),
    canViewBranches ? apiRequest('/branches').catch(() => []) : Promise.resolve([]),
  ]);

  const mapMovement = (s) => ({
    id: s.movement_id,
    medicineId: s.medicine_id,
    medicineName: s.medicine_name,
    branchId: s.branch_id,
    branchName: s.branch_name,
    quantity: Number(s.quantity || 0),
    unitPrice: Number(s.selling_price || 0),
    totalPrice: Number(s.line_total ?? Number(s.quantity || 0) * Number(s.selling_price || 0)),
    createdAt: new Date(s.created_at),
  });

  const sales = normalizeArray(rawSales).map(mapMovement);
  const returns = normalizeArray(rawReturns).map(mapMovement);

  const branches = normalizeArray(rawBranches);
  const now = new Date();

  const buildPeriod = (days) => {
    const startCurrent = new Date(now.getTime() - days * 86400000);
    const startPrior = new Date(now.getTime() - days * 2 * 86400000);

    const currentSales = sales.filter((s) => s.createdAt >= startCurrent);
    const priorSales = sales.filter((s) => s.createdAt >= startPrior && s.createdAt < startCurrent);
    const currentReturns = returns.filter((r) => r.createdAt >= startCurrent);
    const priorReturns = returns.filter((r) => r.createdAt >= startPrior && r.createdAt < startCurrent);

    const sumRev = (arr) => arr.reduce((acc, s) => acc + s.totalPrice, 0);
    const sumUnits = (arr) => arr.reduce((acc, s) => acc + s.quantity, 0);

    const grossRev = sumRev(currentSales);
    const returnsRev = sumRev(currentReturns);
    const currentRev = Math.max(0, grossRev - returnsRev);
    const priorRev = Math.max(0, sumRev(priorSales) - sumRev(priorReturns));

    const grossUnits = sumUnits(currentSales);
    const returnedUnits = sumUnits(currentReturns);
    const currentUnits = Math.max(0, grossUnits - returnedUnits);
    const priorUnits = Math.max(0, sumUnits(priorSales) - sumUnits(priorReturns));

    const calcTrend = (cur, prev) => {
      if (prev <= 0) {
        return { pct: cur > 0 ? 100 : 0, direction: cur > 0 ? 'up' : 'flat' };
      }
      const pct = Math.round(((cur - prev) / prev) * 100);
      return { pct, direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat' };
    };

    const revTrend = calcTrend(currentRev, priorRev);
    const unitsTrend = calcTrend(currentUnits, priorUnits);

    // Revenue series by bucket (net of returns)
    const bucketMap = new Map();
    const bucketKey = (d) =>
      days <= 31 ? d.toISOString().slice(5, 10) : d.toISOString().slice(0, 7);
    for (const s of currentSales) {
      const key = bucketKey(s.createdAt);
      const entry = bucketMap.get(key) || { label: key, value: 0, units: 0 };
      entry.value += s.totalPrice;
      entry.units += s.quantity;
      bucketMap.set(key, entry);
    }
    for (const r of currentReturns) {
      const key = bucketKey(r.createdAt);
      const entry = bucketMap.get(key) || { label: key, value: 0, units: 0 };
      entry.value = Math.max(0, entry.value - r.totalPrice);
      entry.units = Math.max(0, entry.units - r.quantity);
      bucketMap.set(key, entry);
    }
    const series = Array.from(bucketMap.values()).sort((a, b) => a.label.localeCompare(b.label));

    // Top 10 medicines sorted descending by net units sold, then net revenue
    const medMap = new Map();
    for (const s of currentSales) {
      const existing = medMap.get(s.medicineId) || {
        medicineId: s.medicineId,
        name: s.medicineName,
        units: 0,
        revenue: 0,
      };
      existing.units += s.quantity;
      existing.revenue += s.totalPrice;
      medMap.set(s.medicineId, existing);
    }
    for (const r of currentReturns) {
      const existing = medMap.get(r.medicineId);
      if (existing) {
        existing.units = Math.max(0, existing.units - r.quantity);
        existing.revenue = Math.max(0, existing.revenue - r.totalPrice);
      }
    }
    // Fallback to summaryRows if currentSales is sparse for longer windows
    if (medMap.size === 0 && days >= 30) {
      for (const r of normalizeArray(summaryRows)) {
        const existing = medMap.get(r.medicine_id) || {
          medicineId: r.medicine_id,
          name: r.medicine_name,
          units: 0,
          revenue: 0,
        };
        existing.units += Number(r.total_units_sold || 0);
        existing.revenue += Number(r.total_revenue || 0);
        medMap.set(r.medicine_id, existing);
      }
    }
    const top10Medicines = Array.from(medMap.values())
      .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
      .slice(0, 10);

    // Top 3 branches revenue + trend
    const branchCurMap = new Map();
    const branchPrevMap = new Map();
    for (const b of branches) {
      branchCurMap.set(b.branch_id, {
        branchId: b.branch_id,
        name: b.branch_name,
        revenue: 0,
        units: 0,
      });
    }
    for (const s of currentSales) {
      const entry = branchCurMap.get(s.branchId) || {
        branchId: s.branchId,
        name: s.branchName,
        revenue: 0,
        units: 0,
      };
      entry.revenue += s.totalPrice;
      entry.units += s.quantity;
      branchCurMap.set(s.branchId, entry);
    }
    for (const r of currentReturns) {
      const entry = branchCurMap.get(r.branchId);
      if (entry) {
        entry.revenue = Math.max(0, entry.revenue - r.totalPrice);
        entry.units = Math.max(0, entry.units - r.quantity);
      }
    }
    for (const s of priorSales) {
      branchPrevMap.set(s.branchId, (branchPrevMap.get(s.branchId) || 0) + s.totalPrice);
    }
    for (const r of priorReturns) {
      branchPrevMap.set(r.branchId, Math.max(0, (branchPrevMap.get(r.branchId) || 0) - r.totalPrice));
    }

    const top3Branches = Array.from(branchCurMap.values())
      .map((b) => {
        const prev = branchPrevMap.get(b.branchId) || 0;
        const tr = calcTrend(b.revenue, prev);
        return { ...b, trendPct: tr.pct, direction: tr.direction };
      })
      .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
      .slice(0, 3);

    return {
      revenue: currentRev,
      grossRevenue: grossRev,
      returnsRevenue: returnsRev,
      priorRevenue: priorRev,
      revTrend,
      avgOrder: currentSales.length > 0 ? Math.round(currentRev / currentSales.length) : 0,
      units: currentUnits,
      grossUnits,
      returnedUnits,
      priorUnits,
      unitsTrend,
      ordersCount: currentSales.length,
      returnsCount: currentReturns.length,
      series,
      top10Medicines,
      top3Branches,
    };
  };

  // Build 12-month seasonality for 2026 and 2025 + Top 3 branches across Weekly/Monthly/Yearly
  const weekData = buildPeriod(7);
  const monthData = buildPeriod(30);
  const yearData = buildPeriod(365);

  const branchYearMap = new Map();
  for (const b of branches) {
    branchYearMap.set(b.branch_id, {
      branchId: b.branch_id,
      name: b.branch_name,
      weekly: 0,
      monthly: 0,
      yearly: 0,
    });
  }
  const wStart = new Date(now.getTime() - 7 * 86400000);
  const mStart = new Date(now.getTime() - 30 * 86400000);
  const yStart = new Date(now.getTime() - 365 * 86400000);
  for (const s of sales) {
    if (!branchYearMap.has(s.branchId) && s.branchId) {
      branchYearMap.set(s.branchId, {
        branchId: s.branchId,
        name: s.branchName || `Branch #${s.branchId}`,
        weekly: 0,
        monthly: 0,
        yearly: 0,
      });
    }
    const entry = branchYearMap.get(s.branchId);
    if (!entry) continue;
    if (s.createdAt >= wStart) entry.weekly += s.totalPrice;
    if (s.createdAt >= mStart) entry.monthly += s.totalPrice;
    if (s.createdAt >= yStart) entry.yearly += s.totalPrice;
  }
  for (const r of returns) {
    const entry = branchYearMap.get(r.branchId);
    if (!entry) continue;
    if (r.createdAt >= wStart) entry.weekly = Math.max(0, entry.weekly - r.totalPrice);
    if (r.createdAt >= mStart) entry.monthly = Math.max(0, entry.monthly - r.totalPrice);
    if (r.createdAt >= yStart) entry.yearly = Math.max(0, entry.yearly - r.totalPrice);
  }
  const branchSummary3 = Array.from(branchYearMap.values())
    .sort((a, b) => b.yearly - a.yearly)
    .slice(0, 3)
    .map((b) => {
      const match = yearData.top3Branches.find((t) => t.branchId === b.branchId);
      return { ...b, direction: match?.direction || 'up', trendPct: match?.trendPct ?? 0 };
    });

  const buildYearSeasonality = (targetYear) => {
    const months = Array.from({ length: 12 }, () => ({ rev: 0, orders: 0 }));
    for (const s of sales) {
      if (s.createdAt.getUTCFullYear() === targetYear) {
        const m = s.createdAt.getUTCMonth();
        months[m].rev += s.totalPrice;
        months[m].orders += 1;
      }
    }
    for (const r of returns) {
      if (r.createdAt.getUTCFullYear() === targetYear) {
        const m = r.createdAt.getUTCMonth();
        months[m].rev = Math.max(0, months[m].rev - r.totalPrice);
      }
    }
    const total = months.reduce((a, b) => a + b.rev, 0);
    const totalOrders = months.reduce((a, b) => a + b.orders, 0);
    const activeMonths = months.filter((m) => m.rev > 0).length || 1;
    return {
      label: String(targetYear),
      values: months.map((m) => Math.round(m.rev)),
      monthlyAvg: Math.round(total / activeMonths),
      yearTotal: Math.round(total),
      orders: totalOrders,
    };
  };

  return {
    week: weekData,
    month: monthData,
    year: yearData,
    branchSummary3,
    seasonality: [buildYearSeasonality(2026), buildYearSeasonality(2025)],
  };
};

const emitNotificationsUpdated = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('notifications-updated'));
  }
};

export const markNotificationRead = async (id) => {
  const res = await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
  emitNotificationsUpdated();
  return res;
};

export const markAllNotificationsRead = async () => {
  const res = await apiRequest('/notifications/read-all', { method: 'PATCH' });
  emitNotificationsUpdated();
  return res;
};

export const deleteNotification = async (id) => {
  const res = await apiRequest(`/notifications/${id}`, { method: 'DELETE' });
  emitNotificationsUpdated();
  return res;
};

export const clearAllNotifications = async (periodicOnly = false) => {
  const qs = periodicOnly ? '?periodic_only=true' : '';
  const res = await apiRequest(`/notifications${qs}`, { method: 'DELETE' });
  emitNotificationsUpdated();
  return res;
};

export const getInventoryValuation = async () => {
  const data = await apiRequest('/reports/valuation');
  return data?.data || data || null;
};

export const getAiRoiReport = async ({ days = 30, aiOnly = false } = {}) => {
  const qs = new URLSearchParams();
  if (days) qs.set('days', String(days));
  if (aiOnly) qs.set('ai_only', 'true');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const data = await apiRequest(`/reports/ai-roi${suffix}`);
  return data?.data || data || null;
};

export const getSalesHistory = async (limit = 100, type = 'sale') => {
  const data = await apiRequest(`/sales?type=${type}&limit=${limit}`);
  return {
    items: normalizeArray(data).map((s) => ({
      id: s.movement_id,
      saleId: s.reference_id || s.movement_id,
      medicineId: s.medicine_id,
      medicineName: s.medicine_name,
      branchId: s.branch_id,
      branchName: s.branch_name,
      batchId: s.batch_id,
      batchNumber: s.batch_number,
      quantity: Number(s.quantity || 0),
      unitPrice: Number(s.selling_price || 0),
      totalPrice: Number(s.line_total ?? Number(s.quantity || 0) * Number(s.selling_price || 0)),
      soldBy: s.performed_by_name || 'Staff',
      notes: s.notes || '',
      createdAt: s.created_at,
    })),
  };
};

export const getReturnsHistory = (limit = 100) => getSalesHistory(limit, 'return');

export const createSale = (payload) => {
  const headers = {};
  if (payload?.idempotency_key) {
    headers['Idempotency-Key'] = String(payload.idempotency_key);
  }
  return apiRequest('/sales', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
};

export const returnSale = (payload) =>
  apiRequest('/sales/return', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const receivePurchase = async (purchaseId, items) => {
  let payloadItems = items;
  if (!payloadItems) {
    const po = await apiRequest(`/purchases/${purchaseId}`);
    const dbItems = po?.items || po?.data?.items || [];
    payloadItems = dbItems.map((it) => ({
      purchase_item_id: it.purchase_item_id,
      received_quantity: Math.max(1, Number(it.quantity ?? it.quantity_ordered ?? 20) - Number(it.received_quantity ?? it.quantity_received ?? 0)),
      batch_number: `PO${purchaseId}-M${it.medicine_id}-${Date.now().toString().slice(-4)}`,
      expiry_date: '2028-12-31',
      selling_price: Number(it.unit_cost || 50) * 1.2,
    }));
  }
  return apiRequest(`/purchases/${purchaseId}/receive`, {
    method: 'PATCH',
    body: JSON.stringify({ items: payloadItems }),
  });
};

export const dispatchTransfer = (transferId) =>
  apiRequest(`/transfers/${transferId}/dispatch`, {
    method: 'PATCH',
  });

export const completeTransfer = (transferId) =>
  apiRequest(`/transfers/${transferId}/complete`, {
    method: 'PATCH',
  });

export const getMedicineAlternatives = async (medicineId) => {
  try {
    return await apiRequest(`/products/alternatives/${medicineId}`);
  } catch (err) {
    if (err?.status === 404) {
      return { branchAlternatives: [], nearbyBranches: [] };
    }
    throw err;
  }
};

export const logLostSale = async (payload) => {
  try {
    return await apiRequest('/sales/lost', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch (err) {
    if (err?.status === 404) {
      // Fallback queue in localStorage until backend POST /api/sales/lost is deployed
      const key = 'pharmacy_lost_sales_local';
      const prev = JSON.parse(localStorage.getItem(key) || '[]');
      const entry = { ...payload, created_at: new Date().toISOString(), synced: false };
      localStorage.setItem(key, JSON.stringify([entry, ...prev].slice(0, 100)));
      return { localFallback: true, data: entry };
    }
    throw err;
  }
};

export const getCurrentShift = async () => {
  try {
    return await apiRequest('/shifts/current');
  } catch (err) {
    if (err?.status === 404) {
      const saved = localStorage.getItem('pharmacy_active_shift');
      return { data: saved ? JSON.parse(saved) : null };
    }
    throw err;
  }
};

export const openShift = async (payload) => {
  try {
    return await apiRequest('/shifts/open', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch (err) {
    if (err?.status === 404) {
      const shift = {
        shift_id: `SH-${Date.now().toString().slice(-5)}`,
        opening_cash: Number(payload.opening_cash || 0),
        opened_at: new Date().toISOString(),
        status: 'open',
      };
      localStorage.setItem('pharmacy_active_shift', JSON.stringify(shift));
      return { localFallback: true, data: shift };
    }
    throw err;
  }
};

export const closeShift = async (payload) => {
  try {
    return await apiRequest('/shifts/close', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch (err) {
    if (err?.status === 404) {
      const saved = JSON.parse(localStorage.getItem('pharmacy_active_shift') || 'null');
      localStorage.removeItem('pharmacy_active_shift');
      const opening = Number(saved?.opening_cash || 0);
      const actual = Number(payload.actual_cash || 0);
      return {
        localFallback: true,
        data: {
          shift_id: saved?.shift_id || payload.shift_id,
          opening_cash: opening,
          actual_cash: actual,
          expected_cash: opening,
          variance: Number((actual - opening).toFixed(2)),
          closed_at: new Date().toISOString(),
          status: 'closed',
        },
      };
    }
    throw err;
  }
};

export const getBranchPnl = async ({ fromDate, toDate } = {}) => {
  const qp = new URLSearchParams();
  if (fromDate) qp.set('from', fromDate);
  if (toDate) qp.set('to', toDate);
  const qs = qp.toString();
  try {
    const res = await apiRequest(`/reports/branch-pnl${qs ? `?${qs}` : ''}`);
    const rows = Array.isArray(res) ? res : res?.data?.branches || res?.branches || res?.data || res?.items || [];
    const normalized = rows.map((r) => {
      const revenue = Number(r.revenue ?? r.total_revenue ?? r.sales ?? 0);
      const cogs = Number(r.cogs ?? r.total_cogs ?? 0);
      const scrapLoss = Number(r.scrap_loss ?? r.scrapLoss ?? r.expiry_loss ?? 0);
      const opex = Number(r.opex ?? r.total_opex ?? 0);
      const grossProfit = Number(r.gross_profit ?? r.grossProfit ?? revenue - cogs);
      const netProfit = Number(r.net_profit ?? r.netProfit ?? revenue - cogs - scrapLoss - opex);
      const marginPct = revenue > 0 ? Number(((netProfit / revenue) * 100).toFixed(2)) : 0;
      return {
        branchId: r.branch_id ?? r.branchId ?? r.id,
        branchName: r.branch_name ?? r.branchName ?? `Branch #${r.branch_id ?? r.id}`,
        revenue,
        cogs,
        grossProfit,
        scrapLoss,
        opex,
        netProfit,
        marginPct,
        isBleeding: netProfit < 0,
      };
    });
    return { items: normalized, source: 'api' };
  } catch (err) {
    if (err?.status !== 404) throw err;

    const [branchesRes, salesRaw, scrapsRaw, invRes] = await Promise.all([
      apiRequest('/branches').catch(() => []),
      apiRequest('/sales?type=sale&limit=500').catch(() => []),
      apiRequest('/inventory/scraps').catch(() => []),
      getInventory({ limit: 500 }).catch(() => ({ items: [] })),
    ]);

    const costByBatch = new Map();
    for (const item of invRes.items || []) {
      if (item.batchId) costByBatch.set(Number(item.batchId), Number(item.purchasePrice || 0));
    }

    const map = new Map();
    for (const b of normalizeArray(branchesRes)) {
      if (b.is_active === false || b.is_active === 0) continue;
      const id = Number(b.branch_id ?? b.id);
      map.set(id, {
        branchId: id,
        branchName: b.branch_name ?? b.name ?? `Branch #${id}`,
        revenue: 0,
        cogs: 0,
        scrapLoss: 0,
        opex: Number(b.monthly_opex ?? 0),
      });
    }

    for (const s of normalizeArray(salesRaw)) {
      const d = String(s.created_at || '').slice(0, 10);
      if (fromDate && d && d < fromDate) continue;
      if (toDate && d && d > toDate) continue;
      const bId = Number(s.branch_id);
      const entry = map.get(bId) || {
        branchId: bId,
        branchName: s.branch_name || `Branch #${bId}`,
        revenue: 0,
        cogs: 0,
        scrapLoss: 0,
        opex: 0,
      };
      const qty = Number(s.quantity || 0);
      const rev = Number(s.line_total ?? qty * Number(s.selling_price || 0));
      const unitCost = Number(s.purchase_price ?? costByBatch.get(Number(s.batch_id)) ?? Number(s.selling_price || 0) * 0.72);
      entry.revenue += rev;
      entry.cogs += qty * unitCost;
      map.set(bId, entry);
    }

    for (const sc of normalizeArray(scrapsRaw)) {
      const d = String(sc.created_at || '').slice(0, 10);
      if (fromDate && d && d < fromDate) continue;
      if (toDate && d && d > toDate) continue;
      const bId = Number(sc.branch_id);
      const entry = map.get(bId) || {
        branchId: bId,
        branchName: sc.branch_name || `Branch #${bId}`,
        revenue: 0,
        cogs: 0,
        scrapLoss: 0,
        opex: 0,
      };
      entry.scrapLoss += Number(sc.total_loss || 0);
      map.set(bId, entry);
    }

    const items = Array.from(map.values())
      .map((r) => {
        const revenue = Number(r.revenue.toFixed(2));
        const cogs = Number(r.cogs.toFixed(2));
        const scrapLoss = Number(r.scrapLoss.toFixed(2));
        const opex = Number(r.opex.toFixed(2));
        const grossProfit = Number((revenue - cogs).toFixed(2));
        const netProfit = Number((revenue - cogs - scrapLoss - opex).toFixed(2));
        const marginPct = revenue > 0 ? Number(((netProfit / revenue) * 100).toFixed(2)) : 0;
        return {
          ...r,
          revenue,
          cogs,
          grossProfit,
          scrapLoss,
          opex,
          netProfit,
          marginPct,
          isBleeding: netProfit < 0,
        };
      })
      .sort((a, b) => a.netProfit - b.netProfit);

    return { items, source: 'fallback' };
  }
};

export const getEtaReceiptsQueue = async () => {
  try {
    const res = await apiRequest('/eta/receipts-queue');
    const rows = Array.isArray(res) ? res : res?.data || res?.items || [];
    return { items: rows, source: 'api' };
  } catch (err) {
    if (err?.status !== 404) throw err;
    return { items: [], source: 'fallback' };
  }
};

export const retryEtaReceipt = async (receiptQueueId) => {
  return apiRequest(`/eta/receipts-queue/${receiptQueueId}/retry`, { method: 'POST' });
};

export const getDeliverySettlements = async () => {
  try {
    const res = await apiRequest('/delivery/settlements');
    const rows = Array.isArray(res) ? res : res?.data || res?.items || [];
    return { items: rows, source: 'api' };
  } catch (err) {
    if (err?.status !== 404) throw err;
    return { items: [], source: 'fallback' };
  }
};

export const settleDeliveryOrder = async (orderId, payload = {}) => {
  return apiRequest(`/delivery/settlements/${orderId}/settle`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

export const getInsuranceClaimsAging = async () => {
  try {
    const res = await apiRequest('/insurance/claims-aging');
    const rows = Array.isArray(res) ? res : res?.data || res?.items || [];
    return { items: rows, source: 'api' };
  } catch (err) {
    if (err?.status !== 404) throw err;
    return { items: [], source: 'fallback' };
  }
};

export const markInsuranceClaimPaid = async (claimId, payload = {}) => {
  return apiRequest(`/insurance/claims/${claimId}/collect`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

export const getPilotKpis = async ({ branchId, days = 30 } = {}) => {
  const q = new URLSearchParams();
  if (branchId) q.set('branch_id', String(branchId));
  if (days) q.set('days', String(days));
  const qs = q.toString();
  return apiRequest(`/reports/pilot-kpis${qs ? `?${qs}` : ''}`);
};

export const getPilotBaselines = async ({ branchId } = {}) => {
  const q = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
  const res = await apiRequest(`/reports/pilot-baselines${q}`, { raw: true });
  return {
    items: Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [],
    comparison: res?.comparison || null,
  };
};

export const savePilotBaseline = async (payload) => {
  return apiRequest('/reports/pilot-baselines', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};
