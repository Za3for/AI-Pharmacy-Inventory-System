import { apiRequest } from './apiClient';

const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

export const getInventory = async (params = {}) => {
  const queryParams = {};
  const bId = params.branch_id ?? params.branchId;
  if (bId) queryParams.branch_id = bId;
  const mId = params.medicine_id ?? params.medicineId;
  if (mId) queryParams.medicine_id = mId;

  const query = new URLSearchParams(queryParams).toString();
  const data = await apiRequest(`/inventory${query ? `?${query}` : ''}`);
  if (USE_MOCK) return data;

  const rows = Array.isArray(data) ? data : data?.items || [];
  return {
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
      sellingPrice: Number(row.selling_price || 0),
      avgDailyDemand: Number(row.avg_daily_demand || 0),
    })),
  };
};
