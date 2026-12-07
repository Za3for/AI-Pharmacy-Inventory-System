import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getInventory } from '../services/inventoryApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { getBranches } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';
import { daysUntil } from '../utils/dateUtils';

const EXPIRY_WARNING_DAYS = 30;
const INV_PAGE_SIZE = 20;

export default function Inventory() {
  const { tr } = usePreferences();
  const isAdmin = canManageAdmin(getUser());
  const [searchParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(searchParams.get('q') || '');

  useEffect(() => {
    if (!isAdmin) return;
    getBranches()
      .then((res) => setBranches(res.items || []))
      .catch(() => {});
  }, [isAdmin]);

  useEffect(() => {
    setSearch(searchParams.get('q') || '');
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    setError('');
    setLoading(true);
    getInventory(branchId ? { branchId } : {})
      .then((data) => {
        if (!active) return;
        setItems(data.items || []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [branchId]);

  const filtered = items.filter((i) =>
    i.medicineName.toLowerCase().includes(search.trim().toLowerCase()) ||
    i.batchNumber.toLowerCase().includes(search.trim().toLowerCase())
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / INV_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * INV_PAGE_SIZE, safePage * INV_PAGE_SIZE);

  const renderExpiry = (date) => {
    const days = daysUntil(date);
    if (days < 0) return <StatusBadge status="expired" label={`${date} (${tr('Expired', 'منتهي')})`} />;
    if (days <= EXPIRY_WARNING_DAYS) return <StatusBadge status="warning" label={`${date} (${tr(`${days}d left`, `باقي ${days} يوم`)})`} />;
    return date;
  };

  return (
    <div>
      <PageHeader title={tr('Inventory', 'المخزون')} />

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
              {tr('Search medicine or batch', 'ابحث عن دواء أو تشغيلة')}
            </label>
            <input
              id="search"
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder={tr('e.g. Panadol or P-2027', 'مثال: Panadol أو P-2027')}
              className="pill-input"
            />
          </div>

          {isAdmin && (
            <div style={{ flex: '0 1 220px' }}>
              <label htmlFor="branchFilter" style={{ display: 'block', marginBottom: '6px', color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 600 }}>
                {tr('Branch', 'الفرع')}
              </label>
              <select
                id="branchFilter"
                value={branchId}
                onChange={(e) => {
                  setLoading(true);
                  setPage(1);
                  setBranchId(e.target.value);
                }}
                className="pill-input"
              >
                <option value="">{tr('All Branches', 'كل الفروع')}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <AsyncState
          loading={loading}
          error={error}
          empty={!loading && !error && filtered.length === 0}
          emptyMessage={items.length === 0 ? tr('No inventory records found.', 'لا توجد سجلات مخزون.') : tr('No medicines match your search.', 'لا توجد أدوية مطابقة للبحث.')}
        >
          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>{tr('Medicine', 'الدواء')}</th>
                  <th>{tr('Branch', 'الفرع')}</th>
                  <th>{tr('Batch', 'التشغيلة')}</th>
                  <th>{tr('Expiry', 'تاريخ الانتهاء')}</th>
                  <th>{tr('Qty', 'الكمية')}</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((i) => (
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

          {filtered.length > INV_PAGE_SIZE && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                {tr(
                  `Page ${safePage} of ${totalPages} (${filtered.length} records)`,
                  `صفحة ${safePage} من ${totalPages} (${filtered.length} سجل)`,
                )}
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Button variant="secondary" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  {tr('Previous', 'السابق')}
                </Button>
                <Button variant="secondary" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  {tr('Next', 'التالي')}
                </Button>
              </div>
            </div>
          )}
        </AsyncState>
      </Card>
    </div>
  );
}
