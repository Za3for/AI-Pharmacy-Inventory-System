import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Check, ClipboardCheck, ClipboardList, FileCheck2, Flame, MapPin, Plus, Printer, RefreshCw, RotateCcw, ShoppingCart, SlidersHorizontal, Trash2, X } from 'lucide-react';
import M5OperationsPanel from '../components/M5OperationsPanel';
import M7OrderpointsPanel from '../components/M7OrderpointsPanel';
import M8CompliancePanel from '../components/M8CompliancePanel';
import M8LocationsPanel from '../components/M8LocationsPanel';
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
  getPurchaseById,
  getPurchases,
  getSuppliers,
  getTransfers,
  receivePurchase,
} from '../services/pharmacyApi';
import { canApprove, canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { parseGs1DataMatrix } from '../utils/gs1Parser';
import { AsyncState, Button, Card, ModalPortal, PageHeader, StatusBadge } from '../components/ui';
import { formatDateTime } from '../utils/dateUtils';
import { printOperationDocument } from '../utils/printReceipt';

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
  const { lang, tr } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const VALID_TABS = ['transfers', 'purchases', 'receiving', 'scrap', 'cycle-counts', 'supplier-returns', 'orderpoints', 'locations', 'compliance'];
  const [tab, setTab] = useState(VALID_TABS.includes(tabParam) ? tabParam : 'transfers');
  const [transfers, setTransfers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [branches, setBranches] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [fullInventory, setFullInventory] = useState([]);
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
  const [transferLines, setTransferLines] = useState([]);
  const [purchaseForm, setPurchaseForm] = useState({ medicineId: '', branchId: user?.branchId ? String(user.branchId) : '', supplierId: '', quantity: 20, unitCost: 50, notes: '' });
  const [purchaseLines, setPurchaseLines] = useState([]);
  const [receiveModalPo, setReceiveModalPo] = useState(null);
  const [receiveLines, setReceiveLines] = useState([]);
  const [loadingReceiveModal, setLoadingReceiveModal] = useState(false);

  const [prevTabParam, setPrevTabParam] = useState(tabParam);
  if (prevTabParam !== tabParam) {
    setPrevTabParam(tabParam);
    if (VALID_TABS.includes(tabParam)) {
      setTab(tabParam);
    }
  }

  const switchTab = (next) => {
    setTab(next);
    setSelected(null);
    setSearchParams({ tab: next });
  };

  const fetchOpsData = () =>
    Promise.all([
      getTransfers(),
      getPurchases(),
      approver ? getBranches().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      getMedicines({ limit: 100 }),
      getInventory().catch(() => ({ items: [] })),
      getSuppliers().catch(() => ({ items: [] })),
    ]);

  const applyOpsData = ([trRes, puRes, brRes, medRes, invRes, supRes]) => {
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
    setFullInventory(invRes.items || []);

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
  };

  const loadAll = () => {
    setLoading(true);
    setError('');
    return fetchOpsData()
      .then(applyOpsData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    fetchOpsData()
      .then((res) => {
        if (!active) return;
        setError('');
        applyOpsData(res);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const availableTransferBatches = transferForm.medicineId
    ? inventory.filter(
        (b) =>
          String(b.medicineId) === String(transferForm.medicineId) &&
          (!transferForm.fromBranchId || !b.branchId || String(b.branchId) === String(transferForm.fromBranchId)),
      )
    : [];

  const handleAddTransferLine = () => {
    const resolvedBatchId = transferForm.batchId || availableTransferBatches[0]?.batchId || '';
    if (!transferForm.medicineId || !resolvedBatchId || Number(transferForm.quantity) < 1) {
      setActionError(tr('Select medicine, batch, and valid quantity before adding line.', 'اختر الدواء والدفعة والكمية قبل الإضافة.'));
      return;
    }
    if (transferLines.some((l) => Number(l.batchId) === Number(resolvedBatchId))) {
      setActionError(tr('This batch is already in the transfer list.', 'هذه الدفعة مضافة بالفعل في قائمة التحويل.'));
      return;
    }
    const med = medicines.find((m) => String(m.id) === String(transferForm.medicineId));
    const batch = availableTransferBatches.find((b) => String(b.batchId) === String(resolvedBatchId));
    setActionError('');
    setTransferLines((prev) => [
      ...prev,
      {
        batchId: Number(resolvedBatchId),
        batchNumber: batch?.batchNumber || `#${resolvedBatchId}`,
        medicineName: med?.name || batch?.medicineName || `Medicine #${transferForm.medicineId}`,
        quantity: Number(transferForm.quantity),
      },
    ]);
    setTransferForm((prev) => ({ ...prev, medicineId: '', batchId: '', quantity: 5 }));
  };

  const handleCreateTransfer = async (e) => {
    e.preventDefault();
    if (submitting || !transferForm.fromBranchId || !transferForm.toBranchId) return;
    if (transferForm.fromBranchId === transferForm.toBranchId) {
      setActionError(tr('Source and destination branches must be different.', 'يجب أن يختلف الفرع المصدر عن الفرع المستهدف.'));
      return;
    }
    let itemsToSubmit = transferLines.map((l) => ({ batch_id: l.batchId, quantity: l.quantity }));
    if (itemsToSubmit.length === 0) {
      const resolvedBatchId = transferForm.batchId || availableTransferBatches[0]?.batchId || '';
      if (!transferForm.medicineId || !resolvedBatchId) {
        setActionError(tr('Please select a valid source batch with available stock.', 'يرجى اختيار دفعة متاح بها رصيد للتحويل.'));
        return;
      }
      itemsToSubmit = [{ batch_id: Number(resolvedBatchId), quantity: Number(transferForm.quantity) }];
    }
    setSubmitting(true);
    setActionError('');
    setNotice('');
    try {
      await createTransfer({
        fromBranchId: transferForm.fromBranchId,
        toBranchId: transferForm.toBranchId,
        notes: transferForm.notes,
        items: itemsToSubmit,
        requestedBy: user?.name,
      });
      setShowForm(false);
      setTransferLines([]);
      setNotice(tr(`Transfer request submitted (${itemsToSubmit.length} line item(s)).`, `تم إرسال طلب التحويل (${itemsToSubmit.length} أصناف).`));
      setTransferForm({ medicineId: '', batchId: '', fromBranchId: user?.branchId ? String(user.branchId) : '', toBranchId: '', quantity: 5, notes: '' });
      await loadAll();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddPurchaseLine = () => {
    if (!purchaseForm.medicineId || Number(purchaseForm.quantity) < 1) {
      setActionError(tr('Select medicine and valid quantity before adding line.', 'اختر الدواء والكمية قبل الإضافة.'));
      return;
    }
    if (purchaseLines.some((l) => Number(l.medicineId) === Number(purchaseForm.medicineId))) {
      setActionError(tr('This medicine is already in the purchase order.', 'هذا الدواء مضاف بالفعل في أمر الشراء.'));
      return;
    }
    const med = medicines.find((m) => String(m.id) === String(purchaseForm.medicineId));
    setActionError('');
    setPurchaseLines((prev) => [
      ...prev,
      {
        medicineId: Number(purchaseForm.medicineId),
        medicineName: med?.name || `Medicine #${purchaseForm.medicineId}`,
        quantity: Number(purchaseForm.quantity),
        unitCost: Number(purchaseForm.unitCost || 50),
      },
    ]);
    setPurchaseForm((prev) => ({ ...prev, medicineId: '', quantity: 20 }));
  };

  const handleCreatePurchase = async (e) => {
    e.preventDefault();
    if (submitting || !purchaseForm.branchId || !purchaseForm.supplierId) return;
    let itemsToSubmit = purchaseLines.map((l) => ({
      medicine_id: l.medicineId,
      quantity: l.quantity,
      unit_cost: l.unitCost,
    }));
    if (itemsToSubmit.length === 0) {
      if (!purchaseForm.medicineId) return;
      itemsToSubmit = [
        {
          medicine_id: Number(purchaseForm.medicineId),
          quantity: Number(purchaseForm.quantity),
          unit_cost: Number(purchaseForm.unitCost || 50),
        },
      ];
    }
    setSubmitting(true);
    setActionError('');
    setNotice('');
    try {
      await createPurchase({
        branchId: purchaseForm.branchId,
        supplierId: purchaseForm.supplierId,
        notes: purchaseForm.notes,
        items: itemsToSubmit,
        requestedBy: user?.name,
      });
      setShowForm(false);
      setPurchaseLines([]);
      setNotice(tr(`Purchase request submitted (${itemsToSubmit.length} line item(s)).`, `تم إرسال طلب الشراء (${itemsToSubmit.length} أصناف).`));
      setPurchaseForm({
        medicineId: '',
        branchId: user?.branchId ? String(user.branchId) : '',
        supplierId: suppliers[0] ? String(suppliers[0].id) : '',
        quantity: 20,
        unitCost: 50,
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

  useEffect(() => {
    if (!receiveModalPo) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !busyId) setReceiveModalPo(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [receiveModalPo, busyId]);

  const openReceivePurchaseModal = async (poRow) => {
    setActionError('');
    setLoadingReceiveModal(true);
    setReceiveModalPo(poRow);
    try {
      const fullPo = await getPurchaseById(poRow.id);
      const dbItems = fullPo?.items || [];
      const expiryDt = new Date();
      expiryDt.setFullYear(expiryDt.getFullYear() + 2);
      const defaultExpiry = expiryDt.toISOString().slice(0, 10);
      const batchSuffix = String(expiryDt.getTime()).slice(-4);
      setReceiveLines(
        dbItems.map((it) => {
          const ordered = Number(it.quantity ?? it.quantity_ordered ?? 0);
          const already = Number(it.received_quantity ?? it.quantity_received ?? 0);
          const remaining = Math.max(0, ordered - already);
          return {
            purchase_item_id: it.purchase_item_id,
            medicine_name: it.medicine_name || `Medicine #${it.medicine_id}`,
            ordered,
            already,
            remaining,
            received_quantity: remaining,
            batch_number: `PO${poRow.id}-M${it.medicine_id}-${batchSuffix}`,
            expiry_date: defaultExpiry,
            selling_price: Number((Number(it.unit_cost || 50) * 1.25).toFixed(2)),
          };
        }),
      );
    } catch (err) {
      setActionError(err.message);
      setReceiveModalPo(null);
    } finally {
      setLoadingReceiveModal(false);
    }
  };

  const handleSubmitPartialReceive = async (e) => {
    e.preventDefault();
    if (!receiveModalPo) return;
    const activeLines = receiveLines
      .filter((l) => Number(l.received_quantity) > 0)
      .map((l) => ({
        purchase_item_id: l.purchase_item_id,
        received_quantity: Number(l.received_quantity),
        batch_number: String(l.batch_number || '').trim(),
        expiry_date: l.expiry_date,
        selling_price: Number(l.selling_price),
      }));
    if (activeLines.length === 0) {
      setActionError(tr('Enter at least 1 unit to receive.', 'أدخل كمية استلام واحدة على الأقل.'));
      return;
    }
    setBusyId(`recv-po-${receiveModalPo.id}`);
    setActionError('');
    setNotice('');
    try {
      await receivePurchase(receiveModalPo.id, activeLines);
      setNotice(tr(`Purchase order #${receiveModalPo.id} delivery recorded (${activeLines.length} line(s)).`, `تم تسجيل استلام أمر الشراء #${receiveModalPo.id} (${activeLines.length} أصناف).`));
      setReceiveModalPo(null);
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
            {(tab === 'transfers' || tab === 'purchases') && (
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
        <Button variant={tab === 'scrap' ? 'primary' : 'secondary'} onClick={() => switchTab('scrap')}>
          <Flame size={15} /> {tr('Scrap / Write-off', 'الهوالك والمنتهي')}
        </Button>
        <Button variant={tab === 'cycle-counts' ? 'primary' : 'secondary'} onClick={() => switchTab('cycle-counts')}>
          <ClipboardList size={15} /> {tr('Cycle Count', 'الجرد الدوري')}
        </Button>
        <Button variant={tab === 'supplier-returns' ? 'primary' : 'secondary'} onClick={() => switchTab('supplier-returns')}>
          <RotateCcw size={15} /> {tr('Supplier Returns', 'مرتجع الموردين')}
        </Button>
        <Button variant={tab === 'orderpoints' ? 'primary' : 'secondary'} onClick={() => switchTab('orderpoints')}>
          <SlidersHorizontal size={15} /> {tr('Reordering Rules', 'قواعد إعادة الطلب')}
        </Button>
        <Button variant={tab === 'locations' ? 'primary' : 'secondary'} onClick={() => switchTab('locations')}>
          <MapPin size={15} /> {tr('Sub-Locations', 'المواقع الداخلية')}
        </Button>
        {approver && (
          <Button variant={tab === 'compliance' ? 'primary' : 'secondary'} onClick={() => switchTab('compliance')}>
            <FileCheck2 size={15} /> {tr('ETA · Delivery · Insurance', 'الضرائب · الدليفري · التأمين')}
          </Button>
        )}
      </div>

      {showForm && (tab === 'transfers' || tab === 'purchases') && (
        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
            {tab === 'transfers' ? tr('New Transfer Request', 'طلب تحويل جديد') : tr('New Purchase Request', 'طلب شراء جديد')}
          </h3>
          {tab === 'transfers' ? (
            <form onSubmit={handleCreateTransfer}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px' }}>
                <select
                  required={transferLines.length === 0}
                  value={transferForm.medicineId}
                  onChange={(e) => {
                    const medId = e.target.value;
                    const firstBatch = inventory.find(
                      (b) => String(b.medicineId) === String(medId) && (!transferForm.fromBranchId || !b.branchId || String(b.branchId) === String(transferForm.fromBranchId)),
                    );
                    setTransferForm({ ...transferForm, medicineId: medId, batchId: firstBatch ? String(firstBatch.batchId) : '' });
                  }}
                  className="pill-input"
                  aria-label={tr('Medicine', 'الدواء')}
                >
                  <option value="">{tr('Medicine *', 'الدواء *')}</option>
                  {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                {availableTransferBatches.length > 0 ? (
                  <select
                    required={transferLines.length === 0}
                    value={transferForm.batchId || availableTransferBatches[0]?.batchId || ''}
                    onChange={(e) => setTransferForm({ ...transferForm, batchId: e.target.value })}
                    className="pill-input"
                    aria-label={tr('Batch', 'الدفعة')}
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
                    required={transferLines.length === 0}
                    value={transferForm.batchId}
                    onChange={(e) => setTransferForm({ ...transferForm, batchId: e.target.value })}
                    placeholder={tr('Batch ID *', 'رقم الدفعة *')}
                    aria-label={tr('Batch ID', 'رقم الدفعة')}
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
                <input type="number" min="1" required={transferLines.length === 0} value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })} placeholder={tr('Quantity', 'الكمية')} aria-label={tr('Quantity', 'الكمية')} className="pill-input" />
                <input value={transferForm.notes} onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })} placeholder={tr('Notes', 'ملاحظات')} aria-label={tr('Notes', 'ملاحظات')} className="pill-input" />
              </div>

              {transferLines.length > 0 && (
                <div style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '8px', color: '#7dd3fc' }}>
                    {tr(`Transfer Items (${transferLines.length})`, `أصناف التحويل (${transferLines.length})`)}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {transferLines.map((l) => (
                      <div key={l.batchId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px' }}>
                        <span><strong>{l.medicineName}</strong> · {l.batchNumber} · {l.quantity} {tr('units', 'وحدة')}</span>
                        <button type="button" aria-label={tr('Remove transfer item', 'حذف صنف التحويل')} className="btn-pill btn-pill-soft" style={{ padding: '3px 8px', color: '#fda4af' }} onClick={() => setTransferLines((prev) => prev.filter((x) => x.batchId !== l.batchId))}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: '8px', marginTop: '12px', flexWrap: 'wrap' }}>
                <Button type="button" variant="secondary" onClick={handleAddTransferLine}>
                  <Plus size={14} /> {tr('Add Another Item', 'إضافة صنف آخر')}
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? tr('Submitting...', 'جاري الإرسال...') : tr('Submit Transfer', 'إرسال التحويل')}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleCreatePurchase}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px' }}>
                <select required={purchaseLines.length === 0} value={purchaseForm.medicineId} onChange={(e) => setPurchaseForm({ ...purchaseForm, medicineId: e.target.value })} className="pill-input" aria-label={tr('Medicine', 'الدواء')}>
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
                <input type="number" min="1" required={purchaseLines.length === 0} value={purchaseForm.quantity} onChange={(e) => setPurchaseForm({ ...purchaseForm, quantity: e.target.value })} placeholder={tr('Quantity', 'الكمية')} aria-label={tr('Quantity', 'الكمية')} className="pill-input" />
                <input type="number" min="0" step="0.01" value={purchaseForm.unitCost} onChange={(e) => setPurchaseForm({ ...purchaseForm, unitCost: e.target.value })} placeholder={tr('Unit Cost (EGP)', 'سعر التكلفة')} aria-label={tr('Unit Cost', 'سعر التكلفة')} className="pill-input" />
                <input value={purchaseForm.notes} onChange={(e) => setPurchaseForm({ ...purchaseForm, notes: e.target.value })} placeholder={tr('Notes', 'ملاحظات')} aria-label={tr('Notes', 'ملاحظات')} className="pill-input" />
              </div>

              {purchaseLines.length > 0 && (
                <div style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '8px', color: '#7dd3fc' }}>
                    {tr(`Purchase Order Items (${purchaseLines.length})`, `أصناف أمر الشراء (${purchaseLines.length})`)}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {purchaseLines.map((l) => (
                      <div key={l.medicineId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px' }}>
                        <span><strong>{l.medicineName}</strong> · {l.quantity} × EGP {l.unitCost} = <strong>EGP {(l.quantity * l.unitCost).toLocaleString()}</strong></span>
                        <button type="button" aria-label={tr('Remove purchase item', 'حذف صنف الشراء')} className="btn-pill btn-pill-soft" style={{ padding: '3px 8px', color: '#fda4af' }} onClick={() => setPurchaseLines((prev) => prev.filter((x) => x.medicineId !== l.medicineId))}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: '8px', marginTop: '12px', flexWrap: 'wrap' }}>
                <Button type="button" variant="secondary" onClick={handleAddPurchaseLine}>
                  <Plus size={14} /> {tr('Add Another Item', 'إضافة صنف آخر')}
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? tr('Submitting...', 'جاري الإرسال...') : tr('Submit Purchase Order', 'إرسال أمر الشراء')}
                </Button>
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
                            onClick={() => openReceivePurchaseModal(p)}
                          >
                            <Check size={13} /> {tr('Receive Delivery', 'استلام التوريد')}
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
      ) : tab === 'compliance' ? (
        <M8CompliancePanel />
      ) : tab === 'locations' ? (
        <M8LocationsPanel branches={branches} fullInventory={fullInventory} />
      ) : tab === 'orderpoints' ? (
        <M7OrderpointsPanel branches={branches} medicines={medicines} />
      ) : ['scrap', 'cycle-counts', 'supplier-returns'].includes(tab) ? (
        <M5OperationsPanel
          key={tab}
          mode={tab}
          branches={branches}
          suppliers={suppliers}
          purchases={purchases}
          fullInventory={fullInventory}
          onStockChanged={loadAll}
        />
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
                    <div><strong style={{ color: 'var(--text-primary)' }}>{tr('Batch:', 'الدفعة:')}</strong> {selected.batchNumber || '-'}</div>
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
                <div style={{ marginTop: '8px' }}>
                  <Button
                    variant="secondary"
                    style={{ width: '100%', justifyContent: 'center', fontSize: '12.5px' }}
                    onClick={() =>
                      printOperationDocument({
                        kind: tab === 'transfers' ? 'transfer' : 'purchase',
                        id: selected.id,
                        title: tab === 'transfers' ? tr('Transfer Waybill', 'إذن تحويل') : tr('Purchase Order', 'أمر شراء'),
                        status: selected.status,
                        metaRows:
                          tab === 'transfers'
                            ? [
                                [tr('From Branch', 'من فرع'), selected.fromBranchName],
                                [tr('To Branch', 'إلى فرع'), selected.toBranchName],
                                [tr('Requested By', 'مقدم الطلب'), selected.requestedBy],
                                [tr('Date', 'التاريخ'), formatDateTime(selected.createdAt)],
                              ]
                            : [
                                [tr('Branch', 'الفرع'), selected.branchName],
                                [tr('Supplier', 'المورد'), selected.supplier],
                                [tr('Requested By', 'مقدم الطلب'), selected.requestedBy],
                                [tr('Date', 'التاريخ'), formatDateTime(selected.createdAt)],
                              ],
                        items: [
                          {
                            name: selected.medicineName,
                            batch: selected.batchNumber || (selected.estimatedCostEgp ? `EGP ${selected.estimatedCostEgp}` : '—'),
                            quantity: selected.quantity,
                          },
                        ],
                        notes: selected.notes,
                        lang,
                      })
                    }
                  >
                    <Printer size={14} /> {tab === 'transfers' ? tr('Print Waybill', 'طباعة إذن التحويل') : tr('Print Purchase Order', 'طباعة أمر الشراء')}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Partial / Full Purchase Receiving Modal */}
      {receiveModalPo && (
        <ModalPortal>
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr(`Receive Purchase Order #${receiveModalPo.id}`, `استلام أمر الشراء #${receiveModalPo.id}`)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.72)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 100,
          }}
          onClick={() => !busyId && setReceiveModalPo(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '720px',
              maxHeight: '88dvh',
              overflowY: 'auto',
              borderRadius: '20px',
              background: 'linear-gradient(145deg, rgba(17, 25, 45, 0.97) 0%, rgba(10, 16, 30, 0.99) 100%)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.75)',
              padding: '24px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#f8fafc' }}>
                  {tr(`Receive Purchase Order #${receiveModalPo.id}`, `استلام أمر الشراء #${receiveModalPo.id}`)}
                </h3>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  {receiveModalPo.branchName} · {receiveModalPo.supplier} — {tr('Enter full or partial received quantities and real batch details.', 'أدخل الكميات المستلمة كلياً أو جزئياً وبيانات الدفعة الفعلية.')}
                </div>
              </div>
              <button type="button" aria-label={tr('Close', 'إغلاق')} onClick={() => !busyId && setReceiveModalPo(null)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            {loadingReceiveModal ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)' }}>{tr('Loading purchase items...', 'جاري تحميل أصناف أمر الشراء...')}</div>
            ) : (
              <form onSubmit={handleSubmitPartialReceive} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {receiveLines.map((line, idx) => (
                  <div key={line.purchase_item_id} style={{ padding: '12px', borderRadius: '14px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '6px' }}>
                      <strong style={{ fontSize: '14px', color: 'var(--text-primary)' }}>{line.medicine_name}</strong>
                      <span style={{ fontSize: '12px', color: 'var(--forest)' }}>
                        {tr(`Ordered: ${line.ordered} · Received: ${line.already} · Remaining: ${line.remaining}`, `المطلوب: ${line.ordered} · المستلم: ${line.already} · المتبقي: ${line.remaining}`)}
                      </span>
                    </div>
                    <div style={{ marginBottom: '8px' }}>
                      <input
                        type="text"
                        placeholder={tr('Scan 2D GS1 DataMatrix (01/10/17/21) to auto-fill Batch & Expiry...', 'امسح باركود 2D GS1 لتعبئة التشغيلة والصلاحية تلقائياً...')}
                        className="field-input"
                        style={{ fontSize: '12px', paddingBlock: '6px' }}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          const gs1 = parseGs1DataMatrix(e.currentTarget.value);
                          if (gs1) {
                            setReceiveLines((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? {
                                      ...x,
                                      batch_number: gs1.batchNumber || x.batch_number,
                                      expiry_date: gs1.expiryDate || x.expiry_date,
                                    }
                                  : x,
                              ),
                            );
                            e.currentTarget.value = '';
                          }
                        }}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>{tr('Receive Qty', 'كمية الاستلام')}</label>
                        <input
                          type="number"
                          min="0"
                          max={line.remaining}
                          value={line.received_quantity}
                          onChange={(e) => {
                            const val = Math.min(line.remaining, Math.max(0, Number(e.target.value || 0)));
                            setReceiveLines((prev) => prev.map((x, i) => (i === idx ? { ...x, received_quantity: val } : x)));
                          }}
                          className="field-input"
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>{tr('Batch Number', 'رقم الدفعة')}</label>
                        <input
                          type="text"
                          required={Number(line.received_quantity) > 0}
                          value={line.batch_number}
                          onChange={(e) => setReceiveLines((prev) => prev.map((x, i) => (i === idx ? { ...x, batch_number: e.target.value } : x)))}
                          className="field-input"
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>{tr('Expiry Date', 'تاريخ الصلاحية')}</label>
                        <input
                          type="date"
                          required={Number(line.received_quantity) > 0}
                          value={line.expiry_date}
                          onChange={(e) => setReceiveLines((prev) => prev.map((x, i) => (i === idx ? { ...x, expiry_date: e.target.value } : x)))}
                          className="field-input"
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>{tr('Selling Price (EGP)', 'سعر البيع')}</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          required={Number(line.received_quantity) > 0}
                          value={line.selling_price}
                          onChange={(e) => setReceiveLines((prev) => prev.map((x, i) => (i === idx ? { ...x, selling_price: e.target.value } : x)))}
                          className="field-input"
                        />
                      </div>
                    </div>
                  </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                  <Button type="button" variant="secondary" disabled={Boolean(busyId)} onClick={() => setReceiveModalPo(null)}>
                    {tr('Cancel', 'إلغاء')}
                  </Button>
                  <Button type="submit" variant="success" disabled={Boolean(busyId)}>
                    <Check size={14} /> {busyId ? tr('Recording...', 'جاري التسجيل...') : tr('Confirm Stock Receipt', 'تأكيد استلام المخزون')}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}
