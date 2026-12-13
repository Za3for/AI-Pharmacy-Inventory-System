import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Check, ClipboardCheck, Plus, RefreshCw, ShoppingCart, X } from 'lucide-react';
import { getInventory } from '../services/inventoryApi';
import {
  completeTransfer,
  createPurchase,
  createTransfer,
  decidePurchase,
  decideTransfer,
  dispatchTransfer,
  getBranches,
  getMedicines,
  getPurchases,
  getSuppliers,
  getTransfers,
  receivePurchase,
} from '../services/pharmacyApi';
import { canApprove, canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';
import { formatDateTime } from '../utils/dateUtils';

const TRANSFER_STEPS = ['pending', 'approved', 'in_transit', 'completed'];
const PURCHASE_STEPS = ['pending', 'approved', 'ordered', 'received'];

function WorkflowStepper({ steps, currentStatus, tr }) {
  const norm = String(currentStatus || '').toLowerCase();
  const isRejected = norm === 'rejected' || norm === 'cancelled';
  const activeIdx = steps.indexOf(norm);

  return (
    <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
      <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '8px' }}>
        {tr('WORKFLOW LIFECYCLE', 'مسار حالة الطلب')}
      </div>
      {isRejected ? (
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#fb7185' }}>
          {norm.toUpperCase()} — {tr('Workflow stopped; no stock transferred/added.', 'تم إيقاف الطلب دون تعديل المخزون.')}
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {steps.map((step, idx) => {
            const done = activeIdx >= idx;
            return (
              <div key={step} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: done ? 'rgba(16,185,129,0.18)' : 'rgba(148,163,184,0.1)',
                    border: done ? '1px solid rgba(16,185,129,0.4)' : '1px solid rgba(148,163,184,0.2)',
                    color: done ? '#6ee7b7' : '#94a3b8',
                    textTransform: 'capitalize',
                  }}
                >
                  {idx + 1}. {step.replace(/_/g, ' ')}
                </span>
                {idx < steps.length - 1 && <span style={{ color: '#64748b', fontSize: '12px' }}>→</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function Operations() {
  const { tr } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const [tab, setTab] = useState(['transfers', 'purchases', 'receiving'].includes(tabParam) ? tabParam : 'transfers');
  const [transfers, setTransfers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [branches, setBranches] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [selected, setSelected] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const user = getUser();
  const approver = canApprove(user);
  const isAdmin = canManageAdmin(user);
  const canApproveTransfer = (t) => approver && (isAdmin || Number(user?.branchId) === Number(t.fromBranchId));
  const canDispatchTransfer = (t) => t.status === 'approved' && (isAdmin || Number(user?.branchId) === Number(t.fromBranchId));
  const canReceiveTransfer = (t) => t.status === 'in_transit' && (isAdmin || Number(user?.branchId) === Number(t.toBranchId));
  const [transferForm, setTransferForm] = useState({ medicineId: '', batchId: '', fromBranchId: user?.branchId ? String(user.branchId) : '', toBranchId: '', quantity: 5, notes: '' });
  const [purchaseForm, setPurchaseForm] = useState({ medicineId: '', branchId: user?.branchId ? String(user.branchId) : '', supplierId: '', quantity: 20, notes: '' });

  useEffect(() => {
    if (['transfers', 'purchases', 'receiving'].includes(tabParam)) {
      setTab(tabParam);
    }
  }, [tabParam]);

  const switchTab = (next) => {
    setTab(next);
    setSelected(null);
    setSearchParams({ tab: next });
  };

  const loadAll = () => {
    setLoading(true);
    setError('');
    return Promise.all([
      getTransfers(),
      getPurchases(),
      approver ? getBranches().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      getMedicines({ limit: 100 }),
      getInventory().catch(() => ({ items: [] })),
      getSuppliers().catch(() => ({ items: [] })),
    ])
      .then(([trRes, puRes, brRes, medRes, invRes, supRes]) => {
        const trItems = trRes.items || [];
        const puItems = puRes.items || [];
        const supItems = (supRes.items || []).filter((s) => s.status !== 'inactive');
        const todayIso = new Date().toISOString().slice(0, 10);
        const invItems = (invRes.items || []).filter(
          (i) => i.availableQuantity > 0 && (!i.expiryDate || String(i.expiryDate).slice(0, 10) > todayIso),
        );
        setTransfers(trItems);
        setPurchases(puItems);
        setSuppliers(supItems);
        if (supItems.length > 0) {
          setPurchaseForm((prev) => (prev.supplierId ? prev : { ...prev, supplierId: String(supItems[0].id) }));
        }
        setMedicines(medRes.items || []);
        setInventory(invItems);

        if ((brRes.items || []).length > 0) {
          setBranches(brRes.items);
        } else {
          const derived = new Map();
          if (user?.branchId) {
            derived.set(Number(user.branchId), { id: Number(user.branchId), name: user.branchName || user.branch_name || `Branch #${user.branchId}` });
          }
          for (const inv of invItems) {
            if (inv.branchId && !derived.has(Number(inv.branchId))) {
              derived.set(Number(inv.branchId), { id: Number(inv.branchId), name: inv.branchName || `Branch #${inv.branchId}` });
            }
          }
          for (const t of trItems) {
            if (t.fromBranchId && !derived.has(Number(t.fromBranchId))) {
              derived.set(Number(t.fromBranchId), { id: Number(t.fromBranchId), name: t.fromBranchName || `Branch #${t.fromBranchId}` });
            }
            if (t.toBranchId && !derived.has(Number(t.toBranchId))) {
              derived.set(Number(t.toBranchId), { id: Number(t.toBranchId), name: t.toBranchName || `Branch #${t.toBranchId}` });
            }
          }
          for (const p of puItems) {
            if (p.branchId && !derived.has(Number(p.branchId))) {
              derived.set(Number(p.branchId), { id: Number(p.branchId), name: p.branchName || `Branch #${p.branchId}` });
            }
          }
          setBranches(Array.from(derived.values()));
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadAll();
  }, []);

  const availableTransferBatches = transferForm.medicineId
    ? inventory.filter(
        (b) =>
          String(b.medicineId) === String(transferForm.medicineId) &&
          (!transferForm.fromBranchId || !b.branchId || String(b.branchId) === String(transferForm.fromBranchId)),
      )
    : [];

  const handleCreateTransfer = async (e) => {
    e.preventDefault();
    if (submitting || !transferForm.medicineId || !transferForm.fromBranchId || !transferForm.toBranchId) return;
    if (transferForm.fromBranchId === transferForm.toBranchId) {
      setActionError(tr('Source and destination branches must be different.', 'يجب أن يختلف الفرع المصدر عن الفرع المستهدف.'));
      return;
    }
    const resolvedBatchId = transferForm.batchId || availableTransferBatches[0]?.batchId || '';
    if (!resolvedBatchId) {
      setActionError(tr('Please select a valid source batch with available stock.', 'يرجى اختيار تشغيلة متاح بها رصيد للتحويل.'));
      return;
    }
    setSubmitting(true);
    setActionError('');
    setNotice('');
    try {
      await createTransfer({ ...transferForm, batchId: resolvedBatchId, requestedBy: user?.name });
      setShowForm(false);
      setNotice(tr('Transfer request submitted.', 'تم إرسال طلب التحويل.'));
      setTransferForm({ medicineId: '', batchId: '', fromBranchId: user?.branchId ? String(user.branchId) : '', toBranchId: '', quantity: 5, notes: '' });
      await loadAll();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePurchase = async (e) => {
    e.preventDefault();
    if (submitting || !purchaseForm.medicineId || !purchaseForm.branchId || !purchaseForm.supplierId) return;
    setSubmitting(true);
    setActionError('');
    setNotice('');
    try {
      await createPurchase({ ...purchaseForm, requestedBy: user?.name });
      setShowForm(false);
      setNotice(tr('Purchase request submitted.', 'تم إرسال طلب الشراء.'));
      setPurchaseForm({
        medicineId: '',
        branchId: user?.branchId ? String(user.branchId) : '',
        supplierId: suppliers[0] ? String(suppliers[0].id) : '',
        quantity: 20,
        notes: '',
      });
      await loadAll();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (kind, id, action) => {
    setBusyId(`${kind}-${id}`);
    setActionError('');
    setNotice('');
    try {
      if (kind === 'transfers') {
        await decideTransfer(id, action, user?.name);
      } else {
        await decidePurchase(id, action, user?.name);
      }
      setNotice(tr(`Request #${id} updated (${action}).`, `تم تحديث الطلب #${id}.`));
      await loadAll();
      setSelected(null);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmTransferReceipt = async (id) => {
    setBusyId(`recv-${id}`);
    setActionError('');
    setNotice('');
    try {
      await completeTransfer(id);
      setNotice(tr(`Incoming shipment #${id} confirmed and added to branch stock.`, `تم تأكيد استلام الشحنة #${id} وإضافتها للمخزون.`));
      await loadAll();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDispatchTransfer = async (id) => {
    setBusyId(`disp-${id}`);
    setActionError('');
    setNotice('');
    try {
      await dispatchTransfer(id);
      setNotice(tr(`Transfer #${id} dispatched and now in transit.`, `تم شحن التحويل #${id} وهو الآن في الطريق.`));
      await loadAll();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPurchaseReceipt = async (id) => {
    setBusyId(`recv-po-${id}`);
    setActionError('');
    setNotice('');
    try {
      await receivePurchase(id);
      setNotice(tr(`Purchase order #${id} received and added to branch stock.`, `تم استلام أمر الشراء #${id} وإضافته للمخزون.`));
      await loadAll();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const incomingTransfers = transfers.filter((t) => ['approved', 'in_transit'].includes(t.status));
  const incomingPurchases = purchases.filter((p) => ['approved', 'ordered', 'partially_received'].includes(p.status));
  const receivingCount = incomingTransfers.length + incomingPurchases.length;
  const rows = tab === 'transfers' ? transfers : purchases;

  return (
    <div>
      <PageHeader
        title={tr('Operations, Transfers & Receiving', 'العمليات والتحويلات والاستلام')}
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {tab !== 'receiving' && (
              <Button onClick={() => setShowForm((v) => !v)}>
                <Plus size={16} /> {showForm ? tr('Close', 'إغلاق') : tab === 'transfers' ? tr('New Transfer', 'تحويل جديد') : tr('New Purchase', 'أمر شراء جديد')}
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={loadAll}
              disabled={loading}
              aria-label={tr('Refresh operations', 'تحديث العمليات')}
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

      {actionError && (
        <Card style={{ marginBottom: '14px', borderColor: 'rgba(244,63,94,0.45)', background: 'rgba(244,63,94,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
          <div style={{ color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{actionError}</div>
          <Button variant="secondary" onClick={() => setActionError('')} style={{ padding: '4px 10px', fontSize: '11.5px' }}>
            {tr('Dismiss', 'إغلاق')}
          </Button>
        </Card>
      )}

      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <Button variant={tab === 'transfers' ? 'primary' : 'secondary'} onClick={() => switchTab('transfers')}>
          <ArrowLeftRight size={15} /> {tr('Transfers', 'التحويلات')} ({transfers.length})
        </Button>
        <Button variant={tab === 'purchases' ? 'primary' : 'secondary'} onClick={() => switchTab('purchases')}>
          <ShoppingCart size={15} /> {tr('Purchases', 'المشتريات')} ({purchases.length})
        </Button>
        <Button variant={tab === 'receiving' ? 'primary' : 'secondary'} onClick={() => switchTab('receiving')}>
          <ClipboardCheck size={15} /> {tr('Receiving & Shipments', 'الاستلام والشحنات')} ({receivingCount})
        </Button>
      </div>

      {showForm && tab !== 'receiving' && (
        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
            {tab === 'transfers' ? tr('New Transfer Request', 'طلب تحويل جديد') : tr('New Purchase Request', 'طلب شراء جديد')}
          </h3>
          {tab === 'transfers' ? (
            <form onSubmit={handleCreateTransfer} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <select
                required
                value={transferForm.medicineId}
                onChange={(e) => {
                  const medId = e.target.value;
                  const firstBatch = inventory.find(
                    (b) => String(b.medicineId) === String(medId) && (!transferForm.fromBranchId || !b.branchId || String(b.branchId) === String(transferForm.fromBranchId)),
                  );
                  setTransferForm({ ...transferForm, medicineId: medId, batchId: firstBatch ? String(firstBatch.batchId) : '' });
                }}
                className="pill-input"
              >
                <option value="">{tr('Medicine *', 'الدواء *')}</option>
                {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {availableTransferBatches.length > 0 ? (
                <select
                  required
                  value={transferForm.batchId || availableTransferBatches[0]?.batchId || ''}
                  onChange={(e) => setTransferForm({ ...transferForm, batchId: e.target.value })}
                  className="pill-input"
                >
                  {availableTransferBatches.map((b) => (
                    <option key={b.batchId} value={b.batchId}>
                      {b.batchNumber} ({b.availableQuantity} {tr('avail', 'متاح')})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="number"
                  min="1"
                  required
                  value={transferForm.batchId}
                  onChange={(e) => setTransferForm({ ...transferForm, batchId: e.target.value })}
                  placeholder={tr('Batch ID *', 'رقم التشغيلة *')}
                  className="pill-input"
                />
              )}
              <select required value={transferForm.fromBranchId} onChange={(e) => setTransferForm({ ...transferForm, fromBranchId: e.target.value })} className="pill-input" aria-label={tr('From branch', 'من فرع')}>
                <option value="">{tr('From branch *', 'من فرع *')}</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select required value={transferForm.toBranchId} onChange={(e) => setTransferForm({ ...transferForm, toBranchId: e.target.value })} className="pill-input" aria-label={tr('To branch', 'إلى فرع')}>
                <option value="">{tr('To branch *', 'إلى فرع *')}</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input type="number" min="1" required value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })} placeholder={tr('Quantity', 'الكمية')} className="pill-input" />
              <input value={transferForm.notes} onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })} placeholder={tr('Notes', 'ملاحظات')} className="pill-input" />
              <div>
                <Button type="submit" disabled={submitting}>{submitting ? tr('Submitting...', 'جاري الإرسال...') : tr('Submit', 'إرسال')}</Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleCreatePurchase} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <select required value={purchaseForm.medicineId} onChange={(e) => setPurchaseForm({ ...purchaseForm, medicineId: e.target.value })} className="pill-input">
                <option value="">{tr('Medicine *', 'الدواء *')}</option>
                {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <select required value={purchaseForm.branchId} onChange={(e) => setPurchaseForm({ ...purchaseForm, branchId: e.target.value })} className="pill-input" aria-label={tr('Branch', 'الفرع')}>
                <option value="">{tr('Branch *', 'الفرع *')}</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select required value={purchaseForm.supplierId} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierId: e.target.value })} className="pill-input" aria-label={tr('Supplier', 'المورد')}>
                <option value="">{tr('Supplier *', 'المورد *')}</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <input type="number" min="1" required value={purchaseForm.quantity} onChange={(e) => setPurchaseForm({ ...purchaseForm, quantity: e.target.value })} placeholder={tr('Quantity', 'الكمية')} className="pill-input" />
              <input value={purchaseForm.notes} onChange={(e) => setPurchaseForm({ ...purchaseForm, notes: e.target.value })} placeholder={tr('Notes', 'ملاحظات')} className="pill-input" />
              <div>
                <Button type="submit" disabled={submitting}>{submitting ? tr('Submitting...', 'جاري الإرسال...') : tr('Submit', 'إرسال')}</Button>
              </div>
            </form>
          )}
        </Card>
      )}

      {tab === 'receiving' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
              {tr('Incoming Transfer Shipments', 'شحنات التحويل الواردة')} ({incomingTransfers.length})
            </h3>
            <AsyncState loading={loading} error={error} empty={!loading && incomingTransfers.length === 0} emptyMessage={tr('No incoming transfer shipments.', 'لا توجد شحنات تحويل واردة حالياً.')}>
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>{tr('Medicine', 'الدواء')}</th>
                      <th>{tr('Route', 'المسار')}</th>
                      <th>{tr('Expected Qty', 'الكمية المتوقعة')}</th>
                      <th>{tr('Status', 'الحالة')}</th>
                      <th>{tr('Action', 'إجراء')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incomingTransfers.map((t) => (
                      <tr key={t.id}>
                        <td>#{t.id}</td>
                        <td style={{ fontWeight: 600 }}>{t.medicineName}</td>
                        <td>{t.fromBranchName} → {t.toBranchName}</td>
                        <td style={{ fontWeight: 700 }}>{t.quantity}</td>
                        <td><StatusBadge status={t.status} /></td>
                        <td>
                          {canReceiveTransfer(t) ? (
                            <Button
                              variant="success"
                              style={{ padding: '5px 12px', fontSize: '12px' }}
                              disabled={busyId === `recv-${t.id}`}
                              onClick={() => handleConfirmTransferReceipt(t.id)}
                            >
                              <Check size={13} /> {tr('Confirm Receipt', 'تأكيد الاستلام')}
                            </Button>
                          ) : canDispatchTransfer(t) ? (
                            <Button
                              variant="secondary"
                              style={{ padding: '5px 12px', fontSize: '12px' }}
                              disabled={busyId === `disp-${t.id}`}
                              onClick={() => handleDispatchTransfer(t.id)}
                            >
                              <ArrowLeftRight size={13} /> {tr('Dispatch', 'شحن')}
                            </Button>
                          ) : (
                            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                              {t.status === 'approved' ? tr('Awaiting source dispatch', 'بانتظار شحن المصدر') : tr('In transit', 'في الطريق')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </AsyncState>
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
              {tr('Pending Purchase Deliveries', 'توريدات المشتريات قيد الانتظار')} ({incomingPurchases.length})
            </h3>
            <AsyncState loading={loading} error={error} empty={!loading && incomingPurchases.length === 0} emptyMessage={tr('No pending purchase deliveries.', 'لا توجد توريدات مشتريات معلقة.')}>
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>PO #</th>
                      <th>{tr('Medicine', 'الدواء')}</th>
                      <th>{tr('Branch / Supplier', 'الفرع / المورد')}</th>
                      <th>{tr('Expected Qty', 'الكمية المتوقعة')}</th>
                      <th>{tr('Status', 'الحالة')}</th>
                      <th>{tr('Action', 'إجراء')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incomingPurchases.map((p) => (
                      <tr key={p.id}>
                        <td>#{p.id}</td>
                        <td style={{ fontWeight: 600 }}>{p.medicineName}</td>
                        <td>{p.branchName} ({p.supplier})</td>
                        <td style={{ fontWeight: 700 }}>{p.quantity}</td>
                        <td><StatusBadge status={p.status} /></td>
                        <td>
                          <Button
                            variant="success"
                            style={{ padding: '5px 12px', fontSize: '12px' }}
                            disabled={busyId === `recv-po-${p.id}`}
                            onClick={() => handleConfirmPurchaseReceipt(p.id)}
                          >
                            <Check size={13} /> {tr('Confirm Delivery', 'تأكيد الاستلام')}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </AsyncState>
          </Card>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: selected ? '2fr 1fr' : '1fr', gap: '16px' }}>
          <Card>
            <AsyncState loading={loading} error={error} empty={!loading && rows.length === 0}>
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>{tr('Medicine', 'الدواء')}</th>
                      <th>{tab === 'transfers' ? tr('Route', 'المسار') : tr('Branch / Supplier', 'الفرع / المورد')}</th>
                      <th>{tr('Qty', 'الكمية')}</th>
                      <th>{tr('Status', 'الحالة')}</th>
                      <th>{tr('Actions', 'الإجراءات')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td>#{row.id}</td>
                        <td style={{ fontWeight: 600 }}>{row.medicineName}</td>
                        <td>
                          {tab === 'transfers'
                            ? `${row.fromBranchName} → ${row.toBranchName}`
                            : `${row.branchName} (${row.supplier})`}
                        </td>
                        <td>{row.quantity}</td>
                        <td><StatusBadge status={row.status} /></td>
                        <td>
                          {row.status === 'pending' && (tab === 'transfers' ? canApproveTransfer(row) : approver) ? (
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              <Button
                                variant="success"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                disabled={busyId === `${tab}-${row.id}`}
                                onClick={() => handleDecision(tab, row.id, 'approve')}
                              >
                                <Check size={13} /> {tr('Approve', 'موافقة')}
                              </Button>
                              <Button
                                variant="danger"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                disabled={busyId === `${tab}-${row.id}`}
                                onClick={() => handleDecision(tab, row.id, 'reject')}
                              >
                                <X size={13} /> {tr('Reject', 'رفض')}
                              </Button>
                              <Button
                                variant="secondary"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                aria-label={tr(`Track #${row.id}`, `تتبع #${row.id}`)}
                                onClick={() => setSelected(row)}
                              >
                                {tr('Track', 'تتبع')}
                              </Button>
                            </div>
                          ) : (
                            <Button
                              variant="secondary"
                              style={{ padding: '5px 12px', fontSize: '12px' }}
                              aria-label={tr(`Track #${row.id}`, `تتبع #${row.id}`)}
                              onClick={() => setSelected(row)}
                            >
                              {tr('Track', 'تتبع')}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </AsyncState>
          </Card>

          {selected && (
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{tr(`Request #${selected.id}`, `طلب #${selected.id}`)}</h3>
                <StatusBadge status={selected.status} />
              </div>

              <WorkflowStepper
                steps={tab === 'transfers' ? TRANSFER_STEPS : PURCHASE_STEPS}
                currentStatus={selected.status}
                tr={tr}
              />

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13.5px', color: 'var(--text-secondary)', marginTop: '14px' }}>
                <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Medicine:', 'الدواء:')}</strong> {selected.medicineName}</div>
                <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Quantity:', 'الكمية:')}</strong> {selected.quantity} {tr('units', 'وحدة')}</div>
                {tab === 'transfers' ? (
                  <>
                    <div><strong style={{ color: 'var(--text-primary)' }}>{tr('From:', 'من:')}</strong> {selected.fromBranchName}</div>
                    <div><strong style={{ color: 'var(--text-primary)' }}>{tr('To:', 'إلى:')}</strong> {selected.toBranchName}</div>
                    <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Batch:', 'التشغيلة:')}</strong> {selected.batchNumber || '-'}</div>
                  </>
                ) : (
                  <>
                    <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Branch:', 'الفرع:')}</strong> {selected.branchName}</div>
                    <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Supplier:', 'المورد:')}</strong> {selected.supplier}</div>
                    <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Est. Cost:', 'التكلفة التقديرية:')}</strong> EGP {selected.estimatedCostEgp?.toLocaleString()}</div>
                  </>
                )}
                <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Requested By:', 'مقدم الطلب:')}</strong> {selected.requestedBy}</div>
                <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Created:', 'تاريخ الإنشاء:')}</strong> {formatDateTime(selected.createdAt)}</div>
                <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Notes:', 'ملاحظات:')}</strong> {selected.notes || tr('None', 'لا يوجد')}</div>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
