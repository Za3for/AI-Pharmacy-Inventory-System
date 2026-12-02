import { useEffect, useState } from 'react';
import { getInventory } from '../services/inventoryApi';
import { getBranches } from '../services/pharmacyApi';
import {
  AsyncState,
  Card,
  PageHeader,
} from '../components/ui';
import {
  fieldInputStyle,
  tableCellStyle,
  tableHeaderStyle,
} from '../components/uiStyles';
import { daysUntil } from '../utils/dateUtils';

const EXPIRY_WARNING_DAYS = 30;

export default function Inventory() {
  const [items, setItems] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    getBranches()
      .then((res) => setBranches(res.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    getInventory(branchId ? { branchId } : {})
      .then((data) => setItems(data.items || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [branchId]);

  const filtered = items.filter((i) =>
    i.medicineName.toLowerCase().includes(search.trim().toLowerCase()) ||
    i.batchNumber.toLowerCase().includes(search.trim().toLowerCase())
  );

  const qtyStyle = (qty, threshold = 10) =>
    qty < threshold ? { ...tableCellStyle, color: '#dc2626', fontWeight: 700 } : tableCellStyle;

  const expiryStyle = (date) => {
    const days = daysUntil(date);
    if (days < 0) return { ...tableCellStyle, color: '#dc2626', fontWeight: 700 };
    if (days <= EXPIRY_WARNING_DAYS) return { ...tableCellStyle, color: '#d97706', fontWeight: 700 };
    return tableCellStyle;
  };

  const expiryLabel = (date) => {
    const days = daysUntil(date);
    if (days < 0) return `${date} (Expired)`;
    if (days <= EXPIRY_WARNING_DAYS) return `${date} (${days} days left)`;
    return date;
  };

  return (
    <div>
      <PageHeader
        title="Medicines Inventory"
        subtitle="Batch-level stock levels and expiry monitoring across branches"
      />

      <Card>
        <div
          style={{
            display: 'flex',
            gap: '12px',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            marginBottom: '16px',
          }}
        >
          <div style={{ flex: '1 1 240px', maxWidth: '320px' }}>
            <label htmlFor="search" style={{ display: 'block', marginBottom: '6px', color: '#475569', fontSize: '13px', fontWeight: 600 }}>
              Search by medicine or batch
            </label>
            <input
              id="search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="e.g. Panadol or P-2027"
              style={fieldInputStyle}
            />
          </div>

          <div style={{ flex: '0 1 220px' }}>
            <label htmlFor="branchFilter" style={{ display: 'block', marginBottom: '6px', color: '#475569', fontSize: '13px', fontWeight: 600 }}>
              Filter by branch
            </label>
            <select
              id="branchFilter"
              value={branchId}
              onChange={(e) => {
                setLoading(true);
                setBranchId(e.target.value);
              }}
              style={fieldInputStyle}
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <AsyncState
          loading={loading}
          error={error}
          empty={!loading && !error && filtered.length === 0}
          emptyMessage={items.length === 0 ? 'No inventory records found.' : 'No medicines match your search.'}
        >
          <div className="table-scroll">
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={tableHeaderStyle}>Medicine</th>
                  <th style={tableHeaderStyle}>Branch</th>
                  <th style={tableHeaderStyle}>Batch</th>
                  <th style={tableHeaderStyle}>Expiry</th>
                  <th style={tableHeaderStyle}>Qty</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((i) => (
                  <tr key={`${i.branchId}-${i.medicineId}-${i.batchNumber}`}>
                    <td style={tableCellStyle}>{i.medicineName}</td>
                    <td style={tableCellStyle}>{i.branchName || `Branch #${i.branchId}`}</td>
                    <td style={tableCellStyle}>{i.batchNumber}</td>
                    <td style={expiryStyle(i.expiryDate)}>{expiryLabel(i.expiryDate)}</td>
                    <td style={qtyStyle(i.quantity, i.minThreshold)}>{i.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AsyncState>
      </Card>
    </div>
  );
}
