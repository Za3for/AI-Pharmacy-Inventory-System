import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getInventory, getNetworkInventory } from '../services/inventoryApi';
import { getBranches } from '../services/pharmacyApi';
import { AsyncState, Card, PageHeader, StatusBadge } from '../components/ui';
import { daysUntil } from '../utils/dateUtils';

const EXPIRY_WARNING_DAYS = 30;

export default function Inventory() {
  const [searchParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(searchParams.get('q') || '');

  useEffect(() => {
    getBranches()
      .then((res) => setBranches(res.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const req = branchId ? getInventory({ branchId }) : getNetworkInventory(branches);
    req
      .then((data) => setItems(data.items || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [branchId, branches]);

  const filtered = items.filter((i) =>
    i.medicineName.toLowerCase().includes(search.trim().toLowerCase()) ||
    i.batchNumber.toLowerCase().includes(search.trim().toLowerCase())
  );

  const renderExpiry = (date) => {
    const days = daysUntil(date);
    if (days < 0) return <StatusBadge status="expired" label={`${date} (Expired)`} />;
    if (days <= EXPIRY_WARNING_DAYS) return <StatusBadge status="warning" label={`${date} (${days}d left)`} />;
    return date;
  };

  return (
    <div>
      <PageHeader title="Inventory" />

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
            <label htmlFor="search" style={{ display: 'block', marginBottom: '6px', color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 600 }}>
              Search medicine or batch
            </label>
            <input
              id="search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="e.g. Panadol or P-2027"
              className="pill-input"
            />
          </div>

          <div style={{ flex: '0 1 220px' }}>
            <label htmlFor="branchFilter" style={{ display: 'block', marginBottom: '6px', color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 600 }}>
              Branch
            </label>
            <select
              id="branchFilter"
              value={branchId}
              onChange={(e) => {
                setLoading(true);
                setBranchId(e.target.value);
              }}
              className="pill-input"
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
            <table className="clean-table">
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th>Branch</th>
                  <th>Batch</th>
                  <th>Expiry</th>
                  <th>Qty</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((i) => (
                  <tr key={`${i.branchId}-${i.medicineId}-${i.batchNumber}`}>
                    <td style={{ fontWeight: 600 }}>{i.medicineName}</td>
                    <td>{i.branchName || `Branch #${i.branchId}`}</td>
                    <td>{i.batchNumber}</td>
                    <td>{renderExpiry(i.expiryDate)}</td>
                    <td style={{ fontWeight: 700, color: i.quantity < (i.minThreshold || 10) ? '#b91c1c' : 'var(--text-primary)' }}>
                      {i.quantity}
                    </td>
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
