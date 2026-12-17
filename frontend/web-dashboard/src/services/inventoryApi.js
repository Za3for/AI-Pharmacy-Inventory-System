import { apiRequest } from './apiClient';
import { getToken } from './authStore';

const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');

export const getInventory = async (params = {}) => {
  const queryParams = {};
  const bId = params.branch_id ?? params.branchId;
  if (bId) queryParams.branch_id = bId;
  const mId = params.medicine_id ?? params.medicineId;
  if (mId) queryParams.medicine_id = mId;
  if (params.search) queryParams.search = String(params.search).trim();
  const paginated = Boolean(params.page || params.limit);
  if (params.page) queryParams.page = String(params.page);
  if (params.limit) queryParams.limit = String(params.limit);

  const query = new URLSearchParams(queryParams).toString();
  const payload = await apiRequest(`/inventory${query ? `?${query}` : ''}`, paginated ? { raw: true } : {});
  if (USE_MOCK) return payload;

  const data = paginated ? payload?.data : payload;
  const rows = Array.isArray(data) ? data : data?.items || [];
  return {
    ...(paginated && payload?.pagination ? { pagination: payload.pagination } : {}),
    items: rows.map((row) => ({
      id: row.inventory_id,
      branchId: row.branch_id,
      branchName: row.branch_name,
      batchId: row.batch_id,
      medicineId: row.medicine_id,
      medicineName: row.medicine_name,
      barcode: row.barcode || '',
      batchNumber: row.batch_number,
      expiryDate: String(row.expiry_date || '').slice(0, 10),
      quantity: Number(row.quantity || 0),
      reservedQuantity: Number(row.reserved_quantity || 0),
      availableQuantity: Number(row.available_quantity ?? row.quantity ?? 0),
      purchasePrice: Number(row.purchase_price || 0),
      sellingPrice: Number(row.selling_price || 0),
      isExpired: Boolean(row.is_expired),
      effectiveMinStock: Number(row.effective_min_stock ?? row.minimum_stock ?? 0),
      orderpointMaxQuantity: row.orderpoint_max_quantity != null ? Number(row.orderpoint_max_quantity) : null,
      orderMultiple: Number(row.order_multiple || 1),
      leadTimeDays: Number(row.lead_time_days ?? 3),
      effectiveRemovalDate: row.effective_removal_date ? String(row.effective_removal_date).slice(0, 10) : null,
      isPastRemovalDate: Boolean(row.is_past_removal_date),
      avgDailyDemand: Number(row.avg_daily_demand || 0),
    })),
  };
};

export const getScraps = async (params = {}) => {
  const queryParams = {};
  if (params.branchId) queryParams.branch_id = params.branchId;
  if (params.reason) queryParams.reason = params.reason;
  const query = new URLSearchParams(queryParams).toString();
  const data = await apiRequest(`/inventory/scraps${query ? `?${query}` : ''}`);
  const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
  return { items: rows };
};

export const createScrap = async (payload) => {
  return apiRequest('/inventory/scraps', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

export const getCycleCounts = async (params = {}) => {
  const queryParams = {};
  if (params.branchId) queryParams.branch_id = params.branchId;
  const query = new URLSearchParams(queryParams).toString();
  const data = await apiRequest(`/inventory/cycle-counts${query ? `?${query}` : ''}`);
  const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
  return { items: rows };
};

export const createCycleCount = async (payload) => {
  return apiRequest('/inventory/cycle-counts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

export const getSupplierReturns = async (params = {}) => {
  const queryParams = {};
  if (params.branchId) queryParams.branch_id = params.branchId;
  if (params.supplierId) queryParams.supplier_id = params.supplierId;
  const query = new URLSearchParams(queryParams).toString();
  const data = await apiRequest(`/purchases/returns${query ? `?${query}` : ''}`);
  const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
  return { items: rows };
};

export const createSupplierReturn = async (payload) => {
  return apiRequest('/purchases/returns', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

export const getOrderpoints = async (params = {}) => {
  const queryParams = {};
  if (params.branchId) queryParams.branch_id = params.branchId;
  if (params.medicineId) queryParams.medicine_id = params.medicineId;
  const query = new URLSearchParams(queryParams).toString();
  const data = await apiRequest(`/inventory/orderpoints${query ? `?${query}` : ''}`);
  const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
  return { items: rows };
};

export const upsertOrderpoint = async (payload) => {
  return apiRequest('/inventory/orderpoints', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
};

export const deleteOrderpoint = async (orderpointId) => {
  return apiRequest(`/inventory/orderpoints/${orderpointId}`, {
    method: 'DELETE',
  });
};

export const getMedicineUoms = async (medicineId = null) => {
  const path = medicineId ? `/products/medicines/${medicineId}/uoms` : '/products/uoms';
  const data = await apiRequest(path);
  const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
  return { items: rows };
};

export const createMedicineUom = async (medicineId, payload) => {
  return apiRequest(`/products/medicines/${medicineId}/uoms`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

export const deleteMedicineUom = async (uomId) => {
  return apiRequest(`/products/uoms/${uomId}`, {
    method: 'DELETE',
  });
};

export const getBranchLocations = async (params = {}) => {
  const q = params.branchId ? `?branch_id=${params.branchId}` : '';
  const data = await apiRequest(`/inventory/locations${q}`);
  const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
  return { items: rows };
};

export const createBranchLocation = async (payload) => {
  return apiRequest('/inventory/locations', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

export const getLocationStock = async (params = {}) => {
  const queryParams = {};
  if (params.branchId) queryParams.branch_id = params.branchId;
  if (params.locationId) queryParams.location_id = params.locationId;
  const query = new URLSearchParams(queryParams).toString();
  const data = await apiRequest(`/inventory/locations/stock${query ? `?${query}` : ''}`);
  const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
  return { items: rows };
};

export const getLocationMoves = async (params = {}) => {
  const q = params.branchId ? `?branch_id=${params.branchId}` : '';
  const data = await apiRequest(`/inventory/locations/moves${q}`);
  const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
  return { items: rows };
};

export const moveLocationStock = async (payload) => {
  return apiRequest('/inventory/locations/move', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

const calcDaysLeft = (dateStr) => {
  if (!dateStr) return null;
  const target = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
};

export const getReturnWindowBatches = async (params = {}) => {
  const queryParams = {};
  const bId = params.branch_id ?? params.branchId;
  if (bId) queryParams.branch_id = bId;
  const query = new URLSearchParams(queryParams).toString();
  try {
    const data = await apiRequest(`/inventory/return-window${query ? `?${query}` : ''}`);
    const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
    return { items: rows, source: 'api' };
  } catch (err) {
    if (err?.status !== 404) throw err;
    const inv = await getInventory({ ...(bId ? { branchId: bId } : {}), limit: 500 });
    const filtered = (inv.items || [])
      .map((item) => ({
        ...item,
        daysLeft: calcDaysLeft(item.expiryDate),
        tiedCapital: Number((Number(item.quantity || 0) * Number(item.purchasePrice || 0)).toFixed(2)),
      }))
      .filter((item) => Number(item.quantity || 0) > 0 && item.daysLeft !== null && item.daysLeft >= 90 && item.daysLeft <= 180)
      .sort((a, b) => a.daysLeft - b.daysLeft);
    return { items: filtered, source: 'fallback' };
  }
};

export const importOpeningStockFile = async ({ file, branchId, mode = 'preview', force = false }) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('mode', mode);
  if (branchId) formData.append('branch_id', String(branchId));
  if (force) formData.append('force', 'true');

  const token = getToken();
  const res = await fetch(`${API_BASE}/inventory/import-excel`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.message || `Import failed (${res.status})`);
  }
  return payload;
};

export const downloadImportTemplate = async () => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/inventory/import-template`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(`Failed to download template (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'autonomix-opening-stock-template.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

export const getImportHistory = async (branchId) => {
  const q = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
  const data = await apiRequest(`/inventory/import-history${q}`);
  return { items: Array.isArray(data) ? data : data?.data || [] };
};

export const getDeadStockItems = async (params = {}) => {
  const queryParams = {};
  const bId = params.branch_id ?? params.branchId;
  if (bId) queryParams.branch_id = bId;
  const query = new URLSearchParams(queryParams).toString();
  try {
    const data = await apiRequest(`/inventory/dead-stock${query ? `?${query}` : ''}`);
    const rows = Array.isArray(data) ? data : data?.data || data?.items || [];
    return { items: rows, source: 'api' };
  } catch (err) {
    if (err?.status !== 404) throw err;
    const inv = await getInventory({ ...(bId ? { branchId: bId } : {}), limit: 500 });
    const filtered = (inv.items || [])
      .map((item) => ({
        ...item,
        daysLeft: calcDaysLeft(item.expiryDate),
        daysIdle: Number(item.daysSinceLastSale ?? (Number(item.avgDailyDemand || 0) <= 0 ? 90 : 0)),
        tiedCapital: Number((Number(item.quantity || 0) * Number(item.purchasePrice || 0)).toFixed(2)),
      }))
      .filter((item) => Number(item.quantity || 0) > 0 && (item.daysIdle >= 90 || Number(item.avgDailyDemand || 0) <= 0))
      .sort((a, b) => b.tiedCapital - a.tiedCapital);
    return { items: filtered, source: 'fallback' };
  }
};
