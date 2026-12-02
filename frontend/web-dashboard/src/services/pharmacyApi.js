import { apiRequest } from './apiClient';

const toList = (res) => (Array.isArray(res) ? res : res?.items || []);

export const getBranches = async () => {
  const rows = toList(await apiRequest('/branches'));
  return {
    items: rows.map((b) => ({
      id: b.branch_id ?? b.id,
      name: b.branch_name ?? b.name,
      code: b.branch_code ?? b.code,
      address: b.address || '',
      phone: b.phone || '',
      status: b.is_active === false || b.is_active === 0 ? 'inactive' : 'active',
      userCount: Number(b.user_count ?? 0),
      totalUnits: b.total_units !== undefined ? Number(b.total_units) : null,
      medicineLines: b.medicine_lines !== undefined ? Number(b.medicine_lines) : null,
      lowStockCount: b.low_stock_count !== undefined ? Number(b.low_stock_count) : null,
    })),
  };
};

export const createBranch = (payload) =>
  apiRequest('/branches', {
    method: 'POST',
    body: JSON.stringify({
      branch_name: payload.name,
      branch_code: payload.code,
      address: payload.address || undefined,
      phone: payload.phone || undefined,
    }),
  });

export const getCategories = async () => {
  const rows = toList(await apiRequest('/products/categories'));
  return rows.map((c) => ({
    id: c.category_id ?? c.id,
    name: c.category_name ?? c.name,
  }));
};

export const getMedicines = async (params = {}) => {
  const queryParams = {};
  if (params.search) queryParams.search = params.search;
  if (params.categoryId) queryParams.category_id = params.categoryId;
  const query = new URLSearchParams(queryParams).toString();

  const [rows, categories] = await Promise.all([
    apiRequest(`/products/medicines${query ? `?${query}` : ''}`).then(toList),
    getCategories().catch(() => []),
  ]);

  const normalized = rows.map((m) => ({
    id: m.medicine_id ?? m.id,
    categoryId: m.category_id ?? m.categoryId,
    category: m.category_name || m.category || 'General',
    name: m.medicine_name ?? m.name,
    genericName: m.generic_name ?? m.genericName ?? '-',
    barcode: m.barcode || '',
    manufacturer: m.manufacturer || '',
    unit: m.unit || 'Box',
    minThreshold: Number(m.minimum_stock ?? m.minThreshold ?? 0),
    isControlled: Boolean(m.is_controlled),
    isActive: m.is_active !== false && m.is_active !== 0,
  }));

  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.max(1, Number(params.limit || 20));
  const start = (page - 1) * limit;

  return {
    items: normalized.slice(start, start + limit),
    allItems: normalized,
    categories,
    pagination: {
      page,
      limit,
      total: normalized.length,
      totalPages: Math.max(1, Math.ceil(normalized.length / limit)),
    },
  };
};

export const createMedicine = (payload) =>
  apiRequest('/products/medicines', {
    method: 'POST',
    body: JSON.stringify({
      category_id: payload.categoryId ? Number(payload.categoryId) : undefined,
      medicine_name: payload.name,
      generic_name: payload.genericName || undefined,
      unit: payload.unit || 'Box',
      minimum_stock: Number(payload.minThreshold || 0),
    }),
  });

export const getSuppliers = async () => {
  const rows = toList(await apiRequest('/suppliers'));
  return rows.map((s) => ({
    id: s.supplier_id ?? s.id,
    name: s.supplier_name ?? s.name,
  }));
};

export const getDashboardStats = async () => {
  const d = await apiRequest('/reports/dashboard');
  return {
    trackedMedicines: Number(d.tracked_medicines ?? 0),
    totalUnits: Number(d.total_units ?? 0),
    availableUnits: Number(d.available_units ?? 0),
    totalRetailValue: Number(d.total_retail_value ?? 0),
    expiredBatchesCount: Number(d.expired_batches_count ?? 0),
    expiringSoonCount: Number(d.expiring_soon_batches_count ?? 0),
    pendingUsers: Number(d.pending_users ?? 0),
    pendingPurchases: Number(d.pending_purchases ?? 0),
    pendingTransfers: Number(d.pending_transfers ?? 0),
    unitsSoldToday: Number(d.units_sold_today ?? 0),
    todaySalesEgp: Number(d.revenue_today ?? 0),
  };
};

export const getAlerts = async () => {
  const [lowStockRows, expiringRows] = await Promise.all([
    apiRequest('/reports/low-stock').then(toList),
    apiRequest('/reports/expiring-batches?days=30&include_expired=true').then(toList),
  ]);

  const lowStock = lowStockRows.map((i) => ({
    branchId: i.branch_id,
    branchName: i.branch_name,
    medicineId: i.medicine_id,
    medicineName: i.medicine_name,
    unit: i.unit || 'Box',
    quantity: Number(i.available_quantity ?? i.quantity ?? 0),
    minThreshold: Number(i.minimum_stock ?? 0),
  }));

  const expiringBatches = expiringRows.map((i) => ({
    branchId: i.branch_id,
    branchName: i.branch_name,
    batchId: i.batch_id,
    batchNumber: i.batch_number,
    expiryDate: String(i.expiry_date ?? '').slice(0, 10),
    daysToExpiry: Number(i.days_until_expiry ?? 0),
    isExpired: Boolean(i.is_expired),
    medicineId: i.medicine_id,
    medicineName: i.medicine_name,
    quantity: Number(i.available_quantity ?? i.quantity ?? 0),
  }));

  return {
    lowStock,
    expiringBatches,
    summary: {
      lowStockCount: lowStock.length,
      expiringCount: expiringBatches.filter((b) => !b.isExpired && b.daysToExpiry >= 0).length,
      expiredCount: expiringBatches.filter((b) => b.isExpired || b.daysToExpiry < 0).length,
    },
  };
};

export const getTransfers = async () => {
  const rows = toList(await apiRequest('/transfers'));
  return {
    items: rows.map((t) => ({
      id: t.transfer_id ?? t.id,
      fromBranchId: t.source_branch_id,
      fromBranchName: t.source_branch_name,
      toBranchId: t.destination_branch_id,
      toBranchName: t.destination_branch_name,
      requestedBy: t.requested_by_name || 'Staff',
      approvedBy: t.approved_by_name || null,
      status: t.status,
      notes: t.notes || '',
      createdAt: t.requested_at || t.created_at,
    })),
  };
};

export const getTransferDetail = async (id) => {
  const t = await apiRequest(`/transfers/${id}`);
  return {
    id: t.transfer_id ?? t.id,
    fromBranchName: t.source_branch_name,
    toBranchName: t.destination_branch_name,
    requestedBy: t.requested_by_name || 'Staff',
    status: t.status,
    notes: t.notes || '',
    createdAt: t.requested_at,
    items: (t.items || []).map((i) => ({
      batchId: i.batch_id,
      batchNumber: i.batch_number,
      medicineName: i.medicine_name,
      quantity: Number(i.quantity),
    })),
  };
};

export const createTransfer = (payload) =>
  apiRequest('/transfers', {
    method: 'POST',
    body: JSON.stringify({
      source_branch_id: Number(payload.fromBranchId),
      destination_branch_id: Number(payload.toBranchId),
      items: [{ batch_id: Number(payload.batchId), quantity: Number(payload.quantity) }],
      notes: payload.notes || undefined,
    }),
  });

export const actOnTransfer = (id, action) =>
  apiRequest(`/transfers/${id}/${action}`, { method: 'PATCH', body: JSON.stringify({}) });

export const getPurchases = async () => {
  const rows = toList(await apiRequest('/purchases'));
  return {
    items: rows.map((p) => ({
      id: p.purchase_id ?? p.id,
      branchId: p.branch_id,
      branchName: p.branch_name,
      supplierId: p.supplier_id,
      supplier: p.supplier_name,
      requestedBy: p.requested_by_name || 'Staff',
      status: p.status,
      estimatedCostEgp: Number(p.total_amount ?? 0),
      notes: p.notes || '',
      createdAt: p.created_at,
    })),
  };
};

export const getPurchaseDetail = async (id) => {
  const p = await apiRequest(`/purchases/${id}`);
  return {
    id: p.purchase_id ?? p.id,
    branchName: p.branch_name,
    supplier: p.supplier_name,
    requestedBy: p.requested_by_name || 'Staff',
    status: p.status,
    estimatedCostEgp: Number(p.total_amount ?? 0),
    notes: p.notes || '',
    createdAt: p.created_at,
    items: (p.items || []).map((i) => ({
      medicineName: i.medicine_name,
      quantity: Number(i.quantity),
      unitCost: Number(i.unit_cost),
    })),
  };
};

export const createPurchase = (payload) =>
  apiRequest('/purchases', {
    method: 'POST',
    body: JSON.stringify({
      branch_id: payload.branchId ? Number(payload.branchId) : undefined,
      supplier_id: Number(payload.supplierId),
      items: [
        {
          medicine_id: Number(payload.medicineId),
          quantity: Number(payload.quantity),
          unit_cost: Number(payload.unitCost || 50),
        },
      ],
      notes: payload.notes || undefined,
    }),
  });

export const actOnPurchase = (id, action) =>
  apiRequest(`/purchases/${id}/${action}`, { method: 'PATCH', body: JSON.stringify({}) });

export const getRecommendations = async () => {
  const rows = toList(await apiRequest('/recommendations'));
  return {
    items: rows.map((r) => ({
      id: r.recommendation_id ?? r.id,
      type: r.recommendation_type ?? r.type,
      toBranchId: r.target_branch_id,
      toBranchName: r.target_branch_name,
      fromBranchId: r.source_branch_id,
      fromBranchName: r.source_branch_name || 'External Supplier',
      medicineId: r.medicine_id,
      medicineName: r.medicine_name,
      unit: r.unit || 'Box',
      suggestedQty: Number(r.recommended_quantity ?? 0),
      avgDailyDemand: Number(r.estimated_daily_demand ?? 0),
      currentStockSnapshot: Number(r.current_stock_snapshot ?? 0),
      confidence: r.confidence_score !== null && r.confidence_score !== undefined ? Number(r.confidence_score) : null,
      reason: r.reason || '',
      validationNotes: r.validation_notes || '',
      agentName: r.agent_name || 'Agent 3',
      status: r.status,
      createdAt: r.created_at,
    })),
  };
};

export const approveRecommendation = (id, options = {}) =>
  apiRequest(`/recommendations/${id}/approve`, {
    method: 'PATCH',
    body: JSON.stringify(options),
  });

export const rejectRecommendation = (id) =>
  apiRequest(`/recommendations/${id}/reject`, {
    method: 'PATCH',
    body: JSON.stringify({}),
  });

export const getSalesSummary = async (days = 30) => {
  const rows = toList(await apiRequest(`/reports/sales-summary?days=${days}`));
  return rows.map((r) => ({
    branchId: r.branch_id,
    branchName: r.branch_name,
    medicineId: r.medicine_id,
    name: r.medicine_name,
    totalUnitsSold: Number(r.total_units_sold ?? 0),
    dailyDemand: Number(r.avg_daily_demand ?? 0),
    totalRevenue: Number(r.total_revenue ?? 0),
  }));
};

export const getAuditLogs = async (limit = 30) => {
  const rows = toList(await apiRequest(`/reports/audit-logs?limit=${limit}`));
  return rows.map((l) => ({
    id: l.log_id,
    action: l.action,
    actor: l.user_name || l.user_email || 'System',
    target: `${l.entity_type} #${l.entity_id || '-'}`,
    timestamp: l.created_at,
  }));
};

export const getNotifications = async (unreadOnly = false) => {
  const rows = toList(await apiRequest(`/notifications?unread_only=${unreadOnly}&limit=20`));
  return rows.map((n) => ({
    id: n.notification_id,
    title: n.title,
    message: n.message,
    isRead: Boolean(n.is_read),
    createdAt: n.created_at,
  }));
};

export const markNotificationRead = (id) =>
  apiRequest(`/notifications/${id}/read`, { method: 'PATCH', body: JSON.stringify({}) });

export const askChatbot = async (question, branchId = null) => {
  const res = await apiRequest('/chatbot/ask', {
    method: 'POST',
    body: JSON.stringify({
      question,
      ...(branchId ? { branch_id: Number(branchId) } : {}),
    }),
  });
  return {
    reply: res.answer || res.reply || 'No response received.',
    intent: res.intent,
    data: res.data,
  };
};
