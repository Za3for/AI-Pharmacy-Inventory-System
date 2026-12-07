import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, RotateCcw, Search, ShoppingCart } from 'lucide-react';
import { getInventory } from '../services/inventoryApi';
import {
  createSale,
  getReturnsHistory,
  getSalesAnalytics,
  getSalesHistory,
  returnSale,
} from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader } from '../components/ui';
import AnalyticsBento from '../components/ui/AnalyticsBento';
import { formatDateTime } from '../utils/dateUtils';

export default function Sales() {
  const { lang, t, tr } = usePreferences();
  const [tab, setTab] = useState('pos'); // 'pos' | 'history' | 'analytics'
  const [analytics, setAnalytics] = useState(null);
  const [salesHistory, setSalesHistory] = useState([]);
  const [returnsHistory, setReturnsHistory] = useState([]);
  const [returnedSessionMap, setReturnedSessionMap] = useState({});
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // POS Sale State
  const [medSearch, setMedSearch] = useState('');
  const [selectedMedId, setSelectedMedId] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = async () => {
    setError('');
    setLoading(true);
    try {
      const [anRes, histRes, retRes, invRes] = await Promise.all([
        getSalesAnalytics().catch(() => null),
        getSalesHistory(100).catch(() => ({ items: [] })),
        getReturnsHistory(100).catch(() => ({ items: [] })),
        getInventory().catch(() => ({ items: [] })),
      ]);
      const todayIso = new Date().toISOString().slice(0, 10);
      setAnalytics(anRes);
      setSalesHistory(histRes.items || []);
      setReturnsHistory(retRes.items || []);
      setInventory(
        (invRes.items || []).filter(
          (i) => i.availableQuantity > 0 && (!i.expiryDate || String(i.expiryDate).slice(0, 10) > todayIso),
        ),
      );
    } catch (err) {
      setError(err.message || 'Failed to load sales workspace');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const medicineOptions = useMemo(() => {
    const map = new Map();
    for (const row of inventory) {
      if (!map.has(row.medicineId)) {
        map.set(row.medicineId, {
          medicineId: row.medicineId,
          medicineName: row.medicineName,
          totalAvailable: 0,
        });
      }
      map.get(row.medicineId).totalAvailable += row.availableQuantity;
    }
    const q = medSearch.trim().toLowerCase();
    return Array.from(map.values()).filter(
      (m) => !q || m.medicineName.toLowerCase().includes(q),
    );
  }, [inventory, medSearch]);

  const batchOptions = useMemo(() => {
    if (!selectedMedId) return [];
    return inventory.filter((i) => String(i.medicineId) === String(selectedMedId));
  }, [inventory, selectedMedId]);

  const selectedBatch = selectedBatchId
    ? batchOptions.find((b) => String(b.batchId) === String(selectedBatchId)) || null
    : null;
  const selectedMedTotalAvailable = batchOptions.reduce(
    (sum, b) => sum + Number(b.availableQuantity || 0),
    0,
  );
  const matchedSaleRow = salesHistory.find((s) => String(s.medicineId) === String(selectedMedId));
  const estimatedUnitPrice = Number((selectedBatch || batchOptions[0])?.sellingPrice || matchedSaleRow?.unitPrice || 0);
  const estimatedTotal = estimatedUnitPrice * Number(quantity || 0);

  const handleRegisterSale = async (e) => {
    e.preventDefault();
    if (!selectedMedId || Number(quantity) < 1) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      await createSale({
        notes: notes.trim() || undefined,
        items: [
          {
            medicine_id: Number(selectedMedId),
            quantity: Number(quantity),
            ...(selectedBatchId ? { batch_id: Number(selectedBatchId) } : {}),
          },
        ],
      });
      setNotice(tr('Sale registered and stock deducted via FEFO.', 'تم تسجيل عملية البيع وخصم المخزون بنجاح.'));
      setQuantity(1);
      setNotes('');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to register sale');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickReturn = async (sale) => {
    if (!sale.batchId) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      await returnSale({
        ...(sale.branchId ? { branch_id: Number(sale.branchId) } : {}),
        batch_id: Number(sale.batchId),
        quantity: 1,
        notes: `UI Return #${sale.id} (${sale.medicineName})`,
      });
      setReturnedSessionMap((prev) => ({
        ...prev,
        [sale.id]: (prev[sale.id] || 0) + 1,
      }));
      setNotice(tr(`Returned 1 unit of ${sale.medicineName} to stock.`, `تم إرجاع وحدة واحدة من ${sale.medicineName} للمخزون.`));
      await loadAll();
    } catch (err) {
      setError(err.message || 'Return failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={tr('Sales & Returns', 'المبيعات والمرتجعات')}
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant={tab === 'pos' ? 'primary' : 'secondary'} onClick={() => setTab('pos')}>
              <ShoppingCart size={14} /> {tr('Register Sale (POS)', 'تسجيل بيع')}
            </Button>
            <Button variant={tab === 'history' ? 'primary' : 'secondary'} onClick={() => setTab('history')}>
              <RotateCcw size={14} /> {tr('History & Returns', 'السجل والمرتجعات')} ({salesHistory.length})
            </Button>
            <Button variant={tab === 'analytics' ? 'primary' : 'secondary'} onClick={() => setTab('analytics')}>
              {t('salesAnalytics')}
            </Button>
            <Button
              variant="secondary"
              onClick={loadAll}
              disabled={loading}
              aria-label={tr('Refresh sales data', 'تحديث بيانات المبيعات')}
              title={tr('Refresh', 'تحديث')}
            >
              <RefreshCw size={14} />
            </Button>
          </div>
        }
      />

      {notice && (
        <Card style={{ marginBottom: '14px', borderColor: 'rgba(16,185,129,0.45)', background: 'rgba(16,185,129,0.08)' }}>
          <div style={{ color: '#6ee7b7', fontSize: '13px', fontWeight: 600 }}>{notice}</div>
        </Card>
      )}
      {error && (
        <Card style={{ marginBottom: '14px', borderColor: 'rgba(244,63,94,0.45)', background: 'rgba(244,63,94,0.08)' }}>
          <div style={{ color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{error}</div>
        </Card>
      )}

      {tab === 'pos' && (
        <Card style={{ marginBottom: '18px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 700 }}>
            {tr('Point of Sale — Register Medicine Sale', 'نقطة البيع — تسجيل صرف دواء')}
          </h3>
          <form onSubmit={handleRegisterSale} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
            <div>
              <label htmlFor="pos-med-search" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {tr('Search Medicine', 'بحث عن دواء')}
              </label>
              <div style={{ position: 'relative' }}>
                <Search size={14} aria-hidden="true" style={{ position: 'absolute', top: '50%', insetInlineStart: '12px', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input
                  id="pos-med-search"
                  type="text"
                  value={medSearch}
                  onChange={(e) => setMedSearch(e.target.value)}
                  placeholder={tr('Filter medicines...', 'تصفية الأدوية...')}
                  className="field-input"
                  style={{ paddingInlineStart: '34px' }}
                />
              </div>
            </div>

            <div>
              <label htmlFor="pos-med-select" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {tr('Select Medicine *', 'اختر الدواء *')}
              </label>
              <select
                id="pos-med-select"
                required
                value={selectedMedId}
                onChange={(e) => {
                  setSelectedMedId(e.target.value);
                  setSelectedBatchId('');
                }}
                className="field-input"
              >
                <option value="">{tr('Choose medicine...', 'اختر الدواء...')}</option>
                {medicineOptions.map((m) => (
                  <option key={m.medicineId} value={m.medicineId}>
                    {m.medicineName} ({m.totalAvailable} {tr('avail', 'متاح')})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pos-batch-select" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {tr('Batch (FEFO Auto if blank)', 'التشغيلة (تلقائي FEFO)')}
              </label>
              <select
                id="pos-batch-select"
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
                className="field-input"
                disabled={!selectedMedId}
              >
                <option value="">{tr('Auto-allocate FEFO', 'تخصيص تلقائي للأقرب انتهاءً')}</option>
                {batchOptions.map((b) => (
                  <option key={`${b.batchId}-${b.branchId || ''}`} value={b.batchId}>
                    {b.batchNumber} · {b.branchName ? `${b.branchName} · ` : ''}{b.availableQuantity} {tr('units', 'وحدة')} · {b.expiryDate}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pos-quantity" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {tr('Quantity *', 'الكمية *')}
              </label>
              <input
                id="pos-quantity"
                type="number"
                min="1"
                max={selectedBatch ? selectedBatch.availableQuantity : (selectedMedTotalAvailable || undefined)}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value === '' ? '' : Number(e.target.value))}
                className="field-input"
              />
            </div>

            <div>
              <label htmlFor="pos-notes" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {tr('Notes (Optional)', 'ملاحظات (اختياري)')}
              </label>
              <input
                id="pos-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={tr('Prescription / POS note', 'ملاحظة الفاتورة')}
                className="field-input"
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
              {estimatedTotal > 0 && (
                <div style={{ fontSize: '12px', color: '#34d399', fontWeight: 700, marginBottom: '6px' }}>
                  {tr('Estimated Total:', 'الإجمالي التقديري:')} EGP {estimatedTotal.toLocaleString()}
                </div>
              )}
              <Button type="submit" disabled={submitting || !selectedMedId}>
                <ShoppingCart size={15} /> {submitting ? '...' : tr('Complete Sale', 'إتمام البيع')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {tab === 'history' && (
        <Card style={{ marginBottom: '18px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
            {tr('Sales History & Returns Management', 'سجل المبيعات وإدارة المرتجعات')}
          </h3>
          <AsyncState loading={loading} error={error} empty={!loading && salesHistory.length === 0}>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Time', 'الوقت')}</th>
                    <th>{tr('Medicine', 'الدواء')}</th>
                    <th>{tr('Branch', 'الفرع')}</th>
                    <th>{tr('Batch', 'التشغيلة')}</th>
                    <th>{tr('Qty', 'الكمية')}</th>
                    <th>{tr('Total', 'الإجمالي')}</th>
                    <th>{tr('Action', 'إجراء')}</th>
                  </tr>
                </thead>
                <tbody>
                  {salesHistory.slice(0, 40).map((s) => {
                    const returnedInSession = returnedSessionMap[s.id] || 0;
                    const saleIdPattern = new RegExp(`#${s.id}(?:\\D|$)`);
                    const persistedReturns = returnsHistory.filter(
                      (r) => r.notes && saleIdPattern.test(r.notes),
                    ).reduce((sum, r) => sum + r.quantity, 0);
                    const totalReturned = Math.max(returnedInSession, persistedReturns);
                    const remainingQty = Math.max(0, s.quantity - totalReturned);
                    return (
                    <tr key={s.id}>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(s.createdAt)}</td>
                      <td style={{ fontWeight: 600 }}>{s.medicineName}</td>
                      <td>{s.branchName}</td>
                      <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{s.batchNumber}</td>
                      <td>
                        <span>{s.quantity}</span>
                        {totalReturned > 0 && (
                          <span
                            style={{
                              marginInlineStart: '6px',
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: '999px',
                              background: 'rgba(16, 185, 129, 0.16)',
                              color: '#34d399',
                            }}
                          >
                            {tr(`Returned ${totalReturned}`, `مرتجع ${totalReturned}`)}
                          </span>
                        )}
                      </td>
                      <td style={{ fontWeight: 700 }}>EGP {s.totalPrice.toLocaleString()}</td>
                      <td>
                        {remainingQty === 0 ? (
                          <span
                            style={{
                              fontSize: '11.5px',
                              fontWeight: 700,
                              padding: '4px 10px',
                              borderRadius: '999px',
                              background: 'rgba(16, 185, 129, 0.14)',
                              color: '#34d399',
                              border: '1px solid rgba(16, 185, 129, 0.3)',
                            }}
                          >
                            {tr('Fully Returned', 'تم الإرجاع بالكامل')}
                          </span>
                        ) : (
                          <Button
                            variant="secondary"
                            disabled={submitting}
                            style={{ padding: '4px 10px', fontSize: '11.5px' }}
                            onClick={() => handleQuickReturn(s)}
                          >
                            <RotateCcw size={12} /> {tr('Return 1', 'إرجاع 1')}
                          </Button>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </AsyncState>
        </Card>
      )}

      {tab === 'history' && (
        <Card style={{ marginBottom: '18px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
            {tr(`Processed Returns (${returnsHistory.length})`, `المرتجعات المنفذة (${returnsHistory.length})`)}
          </h3>
          {returnsHistory.length === 0 ? (
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
              {tr('No returns recorded yet.', 'لا توجد مرتجعات مسجلة بعد.')}
            </p>
          ) : (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Time', 'الوقت')}</th>
                    <th>{tr('Medicine', 'الدواء')}</th>
                    <th>{tr('Batch', 'التشغيلة')}</th>
                    <th>{tr('Returned Qty', 'الكمية المرتجعة')}</th>
                    <th>{tr('Refund', 'قيمة الاسترداد')}</th>
                    <th>{tr('Notes', 'ملاحظات')}</th>
                  </tr>
                </thead>
                <tbody>
                  {returnsHistory.slice(0, 25).map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(r.createdAt)}</td>
                      <td style={{ fontWeight: 600 }}>{r.medicineName}</td>
                      <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{r.batchNumber}</td>
                      <td style={{ color: '#34d399', fontWeight: 700 }}>+{r.quantity}</td>
                      <td style={{ fontWeight: 700 }}>EGP {r.totalPrice.toLocaleString()}</td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{r.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'analytics' && (
        <AsyncState loading={loading} error={error}>
          {analytics && <AnalyticsBento analytics={analytics} lang={lang} />}
        </AsyncState>
      )}
    </div>
  );
}
