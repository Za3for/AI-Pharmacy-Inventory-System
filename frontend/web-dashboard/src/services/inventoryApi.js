import { apiRequest } from './apiClient';
import { getUser } from './authStore';

export const getInventory = async (params = {}) => {
  const mapped = {};
  if (params.branchId) mapped.branch_id = params.branchId;
  if (params.medicineId) mapped.medicine_id = params.medicineId;
  if (params.lowStock) mapped.low_stock = 'true';
  if (params.expiringWithinDays) mapped.expiring_within_days = params.expiringWithinDays;

  const query = new URLSearchParams(mapped).toString();
  const rows = await apiRequest(`/inventory${query ? `?${query}` : ''}`);
  const list = Array.isArray(rows) ? rows : rows?.items || [];

  return {
    items: list.map((i) => ({
      inventoryId: i.inventory_id ?? i.inventoryId,
      branchId: i.branch_id ?? i.branchId,
      branchName: i.branch_name ?? i.branchName,
      batchId: i.batch_id ?? i.batchId,
      batchNumber: i.batch_number ?? i.batchNumber,
      expiryDate: String(i.expiry_date ?? i.expiryDate ?? '').slice(0, 10),
      medicineId: i.medicine_id ?? i.medicineId,
      medicineName: i.medicine_name ?? i.medicineName,
      genericName: i.generic_name ?? i.genericName,
      unit: i.unit || 'Box',
      minThreshold: Number(i.minimum_stock ?? i.minThreshold ?? 10),
      quantity: Number(i.quantity ?? 0),
      reservedQuantity: Number(i.reserved_quantity ?? 0),
      availableQuantity: Number(i.available_quantity ?? i.quantity ?? 0),
      isExpired: Boolean(i.is_expired),
    })),
  };
};

export const getNetworkInventory = async (branches = []) => {
  const user = getUser();
  if (user?.role === 'admin' && branches.length > 0) {
    const results = await Promise.all(
      branches.map((b) => getInventory({ branchId: b.id }).catch(() => ({ items: [] })))
    );
    return { items: results.flatMap((r) => r.items || []) };
  }
  return getInventory();
};
