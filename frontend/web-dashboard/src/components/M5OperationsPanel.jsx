import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Flame, Plus, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react';
import {
  createCycleCount,
  createScrap,
  createSupplierReturn,
  getCycleCounts,
  getScraps,
  getSupplierReturns,
} from '../services/inventoryApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { parseGs1DataMatrix } from '../utils/gs1Parser';
import { AsyncState, Button, Card, ModalPortal } from './ui';
import { formatDateTime } from '../utils/dateUtils';

const SCRAP_REASONS = [
  { value: 'expired', en: 'Expired', ar: 'منتهي الصلاحية' },
  { value: 'damaged', en: 'Damaged', ar: 'تالف' },
  { value: 'recalled', en: 'Recalled', ar: 'مسحوب من السوق' },
  { value: 'contaminated', en: 'Contaminated', ar: 'ملوّث' },
  { value: 'other', en: 'Other', ar: 'أخرى' },
];

const RETURN_REASONS = [
  { value: 'near_expiry', en: 'Near Expiry', ar: 'قريب الانتهاء' },
  { value: 'expired', en: 'Expired', ar: 'منتهي الصلاحية' },
  { value: 'damaged', en: 'Damaged', ar: 'تالف' },
  { value: 'wrong_item', en: 'Wrong Item', ar: 'صنف خاطئ' },
  { value: 'overstock', en: 'Overstock', ar: 'فائض مخزون' },
  { value: 'recall', en: 'Recall', ar: 'استدعاء من الشركة' },
  { value: 'other', en: 'Other', ar: 'أخرى' },
];

const fmtEgp = (val) =>
  `EGP ${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function M5OperationsPanel({
  mode, // 'scrap' | 'cycle-counts' | 'supplier-returns'
  branches = [],
  suppliers = [],
  purchases = [],
  fullInventory = [],
  onStockChanged,
}) {
  const { lang, tr } = usePreferences();
  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const isManagerOrAdmin =
    isAdmin || ['manager', 'branch_manager', 'central_management'].includes(String(user?.role || '').toLowerCase());
  const canMutate = ['admin', 'manager', 'inventory_staff', 'central_management', 'system_admin', 'branch_manager'].includes(
    String(user?.role || '').toLowerCase(),
  );

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const defaultBranchId = user?.branchId
    ? String(user.branchId)
    : branches[0]?.id
      ? String(branches[0].id)
      : '';

  // Scrap form
  const [scrapForm, setScrapForm] = useState({
    branchId: defaultBranchId,
    batchId: '',
    quantity: 1,
    reason: 'expired',
    notes: '',
  });

  // Cycle count form
  const [ccBranchId, setCcBranchId] = useState(defaultBranchId);
  const [ccNotes, setCcNotes] = useState('');
  const [ccLines, setCcLines] = useState([]);
  const [ccPickBatchId, setCcPickBatchId] = useState('');
  const [ccScanQuery, setCcScanQuery] = useState('');

  // Supplier return form
  const [srForm, setSrForm] = useState({
    branchId: defaultBranchId,
    supplierId: suppliers[0]?.id ? String(suppliers[0].id) : '',
    purchaseId: '',
    reason: 'near_expiry',
    notes: '',
  });
  const [srLines, setSrLines] = useState([]);
  const [srPickBatchId, setSrPickBatchId] = useState('');
  const [srPickQty, setSrPickQty] = useState(1);

  if (!scrapForm.branchId && defaultBranchId) {
    setScrapForm((p) => ({ ...p, branchId: defaultBranchId }));
  }
  if (!ccBranchId && defaultBranchId) {
    setCcBranchId(defaultBranchId);
  }
  if ((!srForm.branchId && defaultBranchId) || (!srForm.supplierId && suppliers[0]?.id)) {
    setSrForm((p) => ({
      ...p,
      branchId: p.branchId || defaultBranchId,
      supplierId: p.supplierId || (suppliers[0]?.id ? String(suppliers[0].id) : ''),
    }));
  }

  const [prevMode, setPrevMode] = useState(mode);
  if (prevMode !== mode) {
    setPrevMode(mode);
    setRows([]);
    setModalOpen(false);
    setFormError('');
    setNotice('');
    setLoading(true);
  }

  const loadData = () => {
    setLoading(true);
    setError('');
    const fetcher =
      mode === 'scrap'
        ? getScraps
        : mode === 'cycle-counts'
          ? getCycleCounts
          : getSupplierReturns;
    return fetcher()
      .then((res) => setRows(res.items || []))
      .catch((err) => setError(err.message || 'Failed to load records.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    const fetcher =
      mode === 'scrap'
        ? getScraps
        : mode === 'cycle-counts'
          ? getCycleCounts
          : getSupplierReturns;
    fetcher()
      .then((res) => {
        if (!active) return;
        setError('');
        setRows(res.items || []);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode]);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const inventoryForBranch = (bId) => {
    const idNum = Number(bId);
    return fullInventory.filter((item) => (!idNum || Number(item.branchId) === idNum) && item.quantity > 0);
  };

  const scrapBranchBatches = useMemo(
    () => inventoryForBranch(scrapForm.branchId).filter((i) => i.availableQuantity > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fullInventory, scrapForm.branchId],
  );

  const ccBranchBatches = useMemo(
    () => inventoryForBranch(ccBranchId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fullInventory, ccBranchId],
  );

  const srBranchBatches = useMemo(
    () => inventoryForBranch(srForm.branchId).filter((i) => i.availableQuantity > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fullInventory, srForm.branchId],
  );

  const kpis = useMemo(() => {
    if (mode === 'scrap') {
      const totalUnits = rows.reduce((s, r) => s + Number(r.quantity || 0), 0);
      const totalLoss = rows.reduce((s, r) => s + Number(r.total_loss || 0), 0);
      return [
        { label: tr('Scrap Records', 'سجلات الهالك'), value: rows.length },
        { label: tr('Units Written Off', 'وحدات مُعدمة'), value: totalUnits.toLocaleString() },
        { label: tr('Total Write-off Loss', 'إجمالي خسارة الهالك'), value: fmtEgp(totalLoss) },
      ];
    }
    if (mode === 'cycle-counts') {
      const totalItems = rows.reduce((s, r) => s + Number(r.total_items || 0), 0);
      const netUnits = rows.reduce((s, r) => s + Number(r.total_variance_units || 0), 0);
      const netVal = rows.reduce((s, r) => s + Number(r.total_variance_value || 0), 0);
      return [
        { label: tr('Count Sessions', 'جلسات الجرد'), value: rows.length },
        { label: tr('Batches Counted', 'الدفعات المجرودة'), value: totalItems.toLocaleString() },
        { label: tr('Net Variance Units', 'صافي فروقات الوحدات'), value: `${netUnits > 0 ? '+' : ''}${netUnits}` },
        { label: tr('Net Variance Value', 'صافي قيمة الفروقات'), value: fmtEgp(netVal) },
      ];
    }
    const totalUnits = rows.reduce(
      (s, r) => s + (r.items || []).reduce((acc, it) => acc + Number(it.quantity || 0), 0),
      0,
    );
    const totalCredit = rows.reduce((s, r) => s + Number(r.total_amount || 0), 0);
    return [
      { label: tr('Return Orders', 'طلبات المرتجع'), value: rows.length },
      { label: tr('Returned Units', 'الوحدات المرتجعة'), value: totalUnits.toLocaleString() },
      { label: tr('Supplier Credit Value', 'قيمة مرتجع الموردين'), value: fmtEgp(totalCredit) },
    ];
  }, [mode, rows, tr]);

  const handleSubmitScrap = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!scrapForm.batchId) {
      setFormError(tr('Please select a batch to scrap.', 'يرجى اختيار دفعة لإعدامها.'));
      return;
    }
    setSubmitting(true);
    try {
      await createScrap({
        ...(isAdmin && scrapForm.branchId ? { branch_id: Number(scrapForm.branchId) } : {}),
        batch_id: Number(scrapForm.batchId),
        quantity: Number(scrapForm.quantity),
        reason: scrapForm.reason,
        notes: scrapForm.notes.trim() || null,
      });
      setModalOpen(false);
      setScrapForm((p) => ({ ...p, batchId: '', quantity: 1, notes: '' }));
      setNotice(tr('Scrap write-off recorded and deducted from inventory.', 'تم تسجيل الهالك وخصمه من المخزون بنجاح.'));
      await loadData();
      onStockChanged?.();
    } catch (err) {
      setFormError(err.message || 'Failed to record scrap.');
    } finally {
      setSubmitting(false);
    }
  };

  const addCycleCountBatch = (invOverride = null) => {
    const inv = invOverride || ccBranchBatches.find((i) => String(i.batchId) === String(ccPickBatchId));
    if (!inv) return;
    if (ccLines.some((l) => Number(l.batchId) === Number(inv.batchId))) return;
    setCcLines((prev) => [
      ...prev,
      {
        batchId: inv.batchId,
        medicineName: inv.medicineName,
        barcode: inv.barcode || '',
        batchNumber: inv.batchNumber,
        reservedQuantity: inv.reservedQuantity,
        countedQuantity: '',
        notes: '',
      },
    ]);
    setCcPickBatchId('');
  };

  const handleCycleScanSubmit = (e) => {
    e?.preventDefault?.();
    const raw = ccScanQuery.trim();
    if (!raw) return;
    const gs1 = parseGs1DataMatrix(raw);
    const code = String(gs1?.ean13 || gs1?.gtin || raw).trim().toLowerCase();
    const gtinCode = String(gs1?.gtin || '').trim().toLowerCase();
    const batchMatch = gs1?.batchNumber ? String(gs1.batchNumber).trim().toLowerCase() : '';
    const found = ccBranchBatches.find((inv) => {
      const bc = String(inv.barcode || '').trim().toLowerCase();
      const bn = String(inv.batchNumber || '').trim().toLowerCase();
      const mn = String(inv.medicineName || '').trim().toLowerCase();
      const barcodeMatches = bc && (bc === code || (gtinCode && bc === gtinCode) || bc.endsWith(code));
      if (batchMatch && bn === batchMatch && (!bc || barcodeMatches)) return true;
      return barcodeMatches || bn === code || mn.includes(raw.toLowerCase());
    });
    if (!found) {
      setFormError(tr(`No branch batch matched "${raw}".`, `لا توجد تشغيلة مطابقة لـ "${raw}".`));
      return;
    }
    setFormError('');
    const existing = ccLines.find((l) => Number(l.batchId) === Number(found.batchId));
    if (existing) {
      setCcLines((prev) =>
        prev.map((l) =>
          Number(l.batchId) === Number(found.batchId)
            ? { ...l, countedQuantity: String(Number(l.countedQuantity || 0) + 1) }
            : l,
        ),
      );
    } else {
      addCycleCountBatch(found);
    }
    setCcScanQuery('');
  };

  const loadTopBranchBatchesForCount = () => {
    const sample = ccBranchBatches.slice(0, 8).map((inv) => ({
      batchId: inv.batchId,
      medicineName: inv.medicineName,
      barcode: inv.barcode || '',
      batchNumber: inv.batchNumber,
      reservedQuantity: inv.reservedQuantity,
      countedQuantity: '',
      notes: '',
    }));
    setCcLines(sample);
  };

  const handleSubmitCycleCount = async (e) => {
    e.preventDefault();
    setFormError('');
    if (ccLines.length === 0) {
      setFormError(tr('Add at least one batch to count.', 'أضف دفعة واحدة على الأقل للجرد.'));
      return;
    }
    const missingCount = ccLines.find((l) => l.countedQuantity === '' || Number.isNaN(Number(l.countedQuantity)) || Number(l.countedQuantity) < 0);
    if (missingCount) {
      setFormError(
        tr(
          `Enter the physical count for ${missingCount.medicineName} (${missingCount.batchNumber}).`,
          `أدخل الجرد الفعلي للصنف ${missingCount.medicineName} (${missingCount.batchNumber}).`,
        ),
      );
      return;
    }
    setSubmitting(true);
    try {
      await createCycleCount({
        ...(isAdmin && ccBranchId ? { branch_id: Number(ccBranchId) } : {}),
        notes: ccNotes.trim() || null,
        items: ccLines.map((l) => ({
          batch_id: Number(l.batchId),
          counted_quantity: Number(l.countedQuantity),
          notes: l.notes?.trim() || null,
        })),
      });
      setModalOpen(false);
      setCcLines([]);
      setCcNotes('');
      setNotice(tr('Cycle count applied and stock reconciled.', 'تم تطبيق الجرد الدوري وتسوية الفروقات بنجاح.'));
      await loadData();
      onStockChanged?.();
    } catch (err) {
      setFormError(err.message || 'Failed to apply cycle count.');
    } finally {
      setSubmitting(false);
    }
  };

  const addSupplierReturnLine = () => {
    const inv = srBranchBatches.find((i) => String(i.batchId) === String(srPickBatchId));
    if (!inv) return;
    const qty = Math.max(1, Math.min(Number(srPickQty || 1), inv.availableQuantity));
    if (srLines.some((l) => Number(l.batchId) === Number(inv.batchId))) return;
    setSrLines((prev) => [
      ...prev,
      {
        batchId: inv.batchId,
        medicineName: inv.medicineName,
        batchNumber: inv.batchNumber,
        availableQuantity: inv.availableQuantity,
        quantity: qty,
        unitCost: inv.purchasePrice || 0,
      },
    ]);
    setSrPickBatchId('');
    setSrPickQty(1);
  };

  const handleSubmitSupplierReturn = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!srForm.supplierId) {
      setFormError(tr('Please select a supplier.', 'يرجى اختيار المورد.'));
      return;
    }
    if (srLines.length === 0) {
      setFormError(tr('Add at least one batch to return.', 'أضف دفعة واحدة على الأقل للمرتجع.'));
      return;
    }
    setSubmitting(true);
    try {
      await createSupplierReturn({
        ...(isAdmin && srForm.branchId ? { branch_id: Number(srForm.branchId) } : {}),
        supplier_id: Number(srForm.supplierId),
        purchase_id: srForm.purchaseId ? Number(srForm.purchaseId) : null,
        reason: srForm.reason,
        notes: srForm.notes.trim() || null,
        items: srLines.map((l) => ({
          batch_id: Number(l.batchId),
          quantity: Number(l.quantity),
          unit_cost: Number(l.unitCost),
        })),
      });
      setModalOpen(false);
      setSrLines([]);
      setSrForm((p) => ({ ...p, purchaseId: '', notes: '' }));
      setNotice(tr('Supplier return recorded and stock deducted.', 'تم تسجيل مرتجع المورد وخصمه من المخزون بنجاح.'));
      await loadData();
      onStockChanged?.();
    } catch (err) {
      setFormError(err.message || 'Failed to create supplier return.');
    } finally {
      setSubmitting(false);
    }
  };

  const title =
    mode === 'scrap'
      ? tr('Scrap & Expiry Write-off', 'إعدام الهوالك والمنتهي الصلاحية')
      : mode === 'cycle-counts'
        ? tr('Cycle Counts & Inventory Reconciliation', 'الجرد الدوري وتسوية الفروقات')
        : tr('Return to Supplier (Vendor Returns)', 'مرتجع المشتريات للموردين');

  const actionLabel =
    mode === 'scrap'
      ? tr('Record Scrap', 'تسجيل هالك')
      : mode === 'cycle-counts'
        ? tr('New Cycle Count', 'جلسة جرد جديدة')
        : tr('New Supplier Return', 'مرتجع لمورد');

  const Icon = mode === 'scrap' ? Flame : mode === 'cycle-counts' ? ClipboardList : RotateCcw;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {notice && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '10px',
            background: 'rgba(16,185,129,0.14)',
            border: '1px solid rgba(16,185,129,0.35)',
            color: '#6ee7b7',
            fontSize: '13px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}
            aria-label="Close notice"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${kpis.length}, minmax(0, 1fr))`, gap: '12px' }}>
        {kpis.map((k) => (
          <Card key={k.label} style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600 }}>{k.label}</div>
            <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: 'var(--text-primary)' }}>
              {k.value}
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            marginBottom: '14px',
          }}
        >
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)' }}>
            <Icon size={17} /> {title}
          </h3>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <Button variant="secondary" size="sm" onClick={loadData} disabled={loading}>
              <RefreshCw size={14} /> {tr('Refresh', 'تحديث')}
            </Button>
            {canMutate && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setFormError('');
                  setModalOpen(true);
                }}
              >
                <Plus size={14} /> {actionLabel}
              </Button>
            )}
          </div>
        </div>
        <AsyncState loading={loading} error={error} empty={!loading && rows.length === 0} emptyMessage={tr('No records yet.', 'لا توجد سجلات حتى الآن.')}>
          {mode === 'scrap' && (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>{tr('Branch', 'الفرع')}</th>
                    <th>{tr('Medicine / Batch', 'الدواء / الدفعة')}</th>
                    <th>{tr('Reason', 'السبب')}</th>
                    <th>{tr('Qty', 'الكمية')}</th>
                    <th>{tr('Loss Value', 'قيمة الخسارة')}</th>
                    <th>{tr('By', 'بواسطة')}</th>
                    <th>{tr('Date', 'التاريخ')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.scrap_id}>
                      <td>#{r.scrap_id}</td>
                      <td>{r.branch_name}</td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{r.medicine_name}</div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                          {r.batch_number} · {String(r.expiry_date || '').slice(0, 10)}
                        </div>
                      </td>
                      <td>
                        <span className="pill-badge" style={{ textTransform: 'capitalize' }}>
                          {String(r.reason || '').replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td style={{ fontWeight: 700, color: '#fb7185' }}>-{r.quantity}</td>
                      <td>{fmtEgp(r.total_loss)}</td>
                      <td>{r.performed_by_name || `#${r.performed_by}`}</td>
                      <td>{formatDateTime(r.created_at, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {mode === 'cycle-counts' && (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>{tr('Branch', 'الفرع')}</th>
                    <th>{tr('Batches Counted', 'الدفعات')}</th>
                    <th>{tr('Net Variance', 'صافي الفرق')}</th>
                    <th>{tr('Value Impact', 'الأثر المالي')}</th>
                    <th>{tr('By', 'بواسطة')}</th>
                    <th>{tr('Date', 'التاريخ')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => {
                    const v = Number(c.total_variance_units || 0);
                    return (
                      <tr key={c.count_id}>
                        <td>#{c.count_id}</td>
                        <td>{c.branch_name}</td>
                        <td>
                          <div style={{ fontWeight: 700 }}>
                            {c.total_items} {tr('batch(es)', 'دفعة')}
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                            {isManagerOrAdmin
                              ? (c.items || [])
                                  .slice(0, 2)
                                  .map((it) => `${it.medicine_name} (${it.system_quantity}→${it.counted_quantity})`)
                                  .join(' · ')
                              : (c.items || [])
                                  .slice(0, 2)
                                  .map((it) => `${it.medicine_name} (${it.counted_quantity})`)
                                  .join(' · ')}
                          </div>
                        </td>
                        <td
                          style={{
                            fontWeight: 800,
                            color: !isManagerOrAdmin
                              ? 'var(--text-muted)'
                              : v > 0
                                ? '#34d399'
                                : v < 0
                                  ? '#fb7185'
                                  : 'var(--text-muted)',
                          }}
                        >
                          {isManagerOrAdmin ? (v > 0 ? `+${v}` : v) : tr('Blind Submitted', 'تم التسليم')}
                        </td>
                        <td>{isManagerOrAdmin ? fmtEgp(c.total_variance_value) : '—'}</td>
                        <td>{c.performed_by_name || `#${c.performed_by}`}</td>
                        <td>{formatDateTime(c.created_at, lang)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {mode === 'supplier-returns' && (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>{tr('Branch', 'الفرع')}</th>
                    <th>{tr('Supplier', 'المورد')}</th>
                    <th>{tr('Reason', 'السبب')}</th>
                    <th>{tr('Items', 'الأصناف')}</th>
                    <th>{tr('Credit Amount', 'قيمة المرتجع')}</th>
                    <th>{tr('By', 'بواسطة')}</th>
                    <th>{tr('Date', 'التاريخ')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((sr) => (
                    <tr key={sr.return_id}>
                      <td>
                        #{sr.return_id}
                        {sr.purchase_id ? (
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>PO #{sr.purchase_id}</div>
                        ) : null}
                      </td>
                      <td>{sr.branch_name}</td>
                      <td style={{ fontWeight: 700 }}>{sr.supplier_name}</td>
                      <td>
                        <span className="pill-badge" style={{ textTransform: 'capitalize' }}>
                          {String(sr.reason || '').replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td>
                        {(sr.items || []).map((it) => (
                          <div key={it.return_item_id} style={{ fontSize: '12px' }}>
                            {it.medicine_name} ({it.batch_number}) × {it.quantity}
                          </div>
                        ))}
                      </td>
                      <td style={{ fontWeight: 700 }}>{fmtEgp(sr.total_amount)}</td>
                      <td>{sr.performed_by_name || `#${sr.performed_by}`}</td>
                      <td>{formatDateTime(sr.created_at, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AsyncState>
      </Card>

      {modalOpen && (
        <ModalPortal>
          <div
            className="modal-backdrop"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1200,
              background: 'rgba(2,6,23,0.72)',
              backdropFilter: 'blur(6px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setModalOpen(false);
            }}
          >
            <div
              className="modal-card"
              role="dialog"
              aria-modal="true"
              style={{
                width: '100%',
                maxWidth: mode === 'scrap' ? '520px' : '720px',
                maxHeight: '88vh',
                overflowY: 'auto',
                background: 'var(--surface-1)',
                border: '1px solid var(--border-strong)',
                borderRadius: '18px',
                padding: '22px',
                boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '16px' }}>
                  <Icon size={18} /> {actionLabel}
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close modal"
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={18} />
                </button>
              </div>

              {formError && (
                <div
                  style={{
                    marginBottom: '12px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    background: 'rgba(244,63,94,0.14)',
                    border: '1px solid rgba(244,63,94,0.35)',
                    color: '#fda4af',
                    fontSize: '12.5px',
                  }}
                >
                  {formError}
                </div>
              )}

              {mode === 'scrap' && (
                <form onSubmit={handleSubmitScrap} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {isAdmin && (
                    <label className="field-label">
                      {tr('Branch', 'الفرع')}
                      <select
                        className="pill-input"
                        value={scrapForm.branchId}
                        onChange={(e) => setScrapForm((p) => ({ ...p, branchId: e.target.value, batchId: '' }))}
                      >
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className="field-label">
                    {tr('Batch (includes expired stock)', 'الدفعة (تشمل المنتهي الصلاحية)')}
                    <select
                      className="pill-input"
                      value={scrapForm.batchId}
                      onChange={(e) => setScrapForm((p) => ({ ...p, batchId: e.target.value }))}
                      required
                    >
                      <option value="">{tr('Select batch...', 'اختر الدفعة...')}</option>
                      {scrapBranchBatches.map((inv) => (
                        <option key={`${inv.branchId}-${inv.batchId}`} value={inv.batchId}>
                          {inv.medicineName} — {inv.batchNumber} (Avail: {inv.availableQuantity}
                          {inv.isExpired ? ' · EXPIRED' : ` · Exp ${inv.expiryDate}`})
                        </option>
                      ))}
                    </select>
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <label className="field-label">
                      {tr('Quantity to Scrap', 'الكمية المُعدمة')}
                      <input
                        className="pill-input"
                        type="number"
                        min={1}
                        value={scrapForm.quantity}
                        onChange={(e) => setScrapForm((p) => ({ ...p, quantity: e.target.value }))}
                        required
                      />
                    </label>
                    <label className="field-label">
                      {tr('Reason', 'السبب')}
                      <select
                        className="pill-input"
                        value={scrapForm.reason}
                        onChange={(e) => setScrapForm((p) => ({ ...p, reason: e.target.value }))}
                      >
                        {SCRAP_REASONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {tr(r.en, r.ar)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="field-label">
                    {tr('Notes (optional)', 'ملاحظات (اختياري)')}
                    <textarea
                      className="pill-input"
                      rows={2}
                      value={scrapForm.notes}
                      onChange={(e) => setScrapForm((p) => ({ ...p, notes: e.target.value }))}
                      placeholder={tr('Disposal certificate or damage notes...', 'رقم محضر الإعدام أو ملاحظات التلف...')}
                    />
                  </label>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                    <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                      {tr('Cancel', 'إلغاء')}
                    </Button>
                    <Button type="submit" variant="primary" disabled={submitting}>
                      {submitting ? tr('Saving...', 'جاري الحفظ...') : tr('Confirm Scrap Write-off', 'تأكيد إعدام الهالك')}
                    </Button>
                  </div>
                </form>
              )}

              {mode === 'cycle-counts' && (
                <form onSubmit={handleSubmitCycleCount} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: '10px',
                      background: 'rgba(59, 130, 246, 0.1)',
                      border: '1px solid rgba(59, 130, 246, 0.35)',
                      fontSize: '12.5px',
                      color: '#93c5fd',
                      fontWeight: 600,
                    }}
                  >
                    {tr(
                      'Blind Cycle Count: System stock is hidden. Scan or pick items and enter the exact physical quantity on shelf.',
                      'الجرد الأعمى: رصيد السيستم مخفي تماماً. امسح الباركود أو اختر الصنف وأدخل الكمية الفعلية على الرف فقط.',
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    {isAdmin && (
                      <label className="field-label" style={{ flex: 1, minWidth: '180px' }}>
                        {tr('Branch', 'الفرع')}
                        <select
                          className="pill-input"
                          value={ccBranchId}
                          onChange={(e) => {
                            setCcBranchId(e.target.value);
                            setCcLines([]);
                          }}
                        >
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <Button type="button" variant="secondary" size="sm" onClick={loadTopBranchBatchesForCount}>
                      {tr('Load Top 8 Batches', 'تحميل أول 8 دفعات')}
                    </Button>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <label className="field-label" style={{ flex: '1 1 240px' }}>
                      {tr('Scan Barcode / GS1 or Search Name', 'امسح الباركود أو ابحث بالاسم')}
                      <input
                        className="pill-input"
                        value={ccScanQuery}
                        onChange={(e) => setCcScanQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCycleScanSubmit();
                          }
                        }}
                        placeholder={tr('Scan barcode, GS1 or type medicine...', 'امسح الباركود أو اكتب اسم الدواء...')}
                      />
                    </label>
                    <Button type="button" variant="secondary" size="sm" onClick={handleCycleScanSubmit} disabled={!ccScanQuery.trim()}>
                      <Plus size={14} /> {tr('Scan / Add', 'مسح / إضافة')}
                    </Button>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                    <label className="field-label" style={{ flex: 1 }}>
                      {tr('Add Batch to Count', 'إضافة دفعة للجرد')}
                      <select
                        className="pill-input"
                        value={ccPickBatchId}
                        onChange={(e) => setCcPickBatchId(e.target.value)}
                      >
                        <option value="">{tr('Select batch...', 'اختر الدفعة...')}</option>
                        {ccBranchBatches.map((inv) => (
                          <option key={`${inv.branchId}-${inv.batchId}`} value={inv.batchId}>
                            {inv.medicineName} — {inv.batchNumber}{inv.barcode ? ` · ${inv.barcode}` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button type="button" variant="secondary" size="sm" onClick={() => addCycleCountBatch()} disabled={!ccPickBatchId}>
                      <Plus size={14} /> {tr('Add', 'إضافة')}
                    </Button>
                  </div>

                  {ccLines.length > 0 && (
                    <div className="table-scroll">
                      <table className="clean-table">
                        <thead>
                          <tr>
                            <th>{tr('Medicine & Barcode', 'الدواء والباركود')}</th>
                            <th>{tr('Physical Count', 'الجرد الفعلي')}</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {ccLines.map((line, idx) => (
                            <tr key={line.batchId}>
                              <td>
                                <div style={{ fontWeight: 700 }}>{line.medicineName}</div>
                                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                                  {line.batchNumber}
                                  {line.barcode ? ` · ${line.barcode}` : ''}
                                </div>
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    style={{ padding: '6px 12px', fontSize: '15px', fontWeight: 800, minWidth: '38px' }}
                                    onClick={() => {
                                      setCcLines((prev) =>
                                        prev.map((row, i) =>
                                          i === idx
                                            ? { ...row, countedQuantity: String(Math.max(0, Number(row.countedQuantity || 0) - 1)) }
                                            : row,
                                        ),
                                      );
                                    }}
                                  >
                                    −
                                  </Button>
                                  <input
                                    className="pill-input"
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    placeholder="0"
                                    style={{ width: '88px', textAlign: 'center', fontWeight: 800, fontSize: '15px' }}
                                    value={line.countedQuantity}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setCcLines((prev) =>
                                        prev.map((row, i) => (i === idx ? { ...row, countedQuantity: val } : row)),
                                      );
                                    }}
                                  />
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    style={{ padding: '6px 12px', fontSize: '15px', fontWeight: 800, minWidth: '38px' }}
                                    onClick={() => {
                                      setCcLines((prev) =>
                                        prev.map((row, i) =>
                                          i === idx
                                            ? { ...row, countedQuantity: String(Math.max(0, Number(row.countedQuantity || 0) + 1)) }
                                            : row,
                                        ),
                                      );
                                    }}
                                  >
                                    +
                                  </Button>
                                </div>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  onClick={() => setCcLines((prev) => prev.filter((_, i) => i !== idx))}
                                  style={{ background: 'none', border: 'none', color: '#fb7185', cursor: 'pointer', padding: '6px' }}
                                  aria-label="Remove line"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <label className="field-label">
                    {tr('Count Session Notes', 'ملاحظات جلسة الجرد')}
                    <input
                      className="pill-input"
                      value={ccNotes}
                      onChange={(e) => setCcNotes(e.target.value)}
                      placeholder={tr('e.g. Monthly shelf cycle count', 'مثال: جرد شهري للرفوف')}
                    />
                  </label>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                    <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                      {tr('Cancel', 'إلغاء')}
                    </Button>
                    <Button type="submit" variant="primary" disabled={submitting || ccLines.length === 0}>
                      {submitting ? tr('Applying...', 'جاري التطبيق...') : tr('Apply Cycle Count', 'تطبيق الجرد وتسوية المخزون')}
                    </Button>
                  </div>
                </form>
              )}

              {mode === 'supplier-returns' && (
                <form onSubmit={handleSubmitSupplierReturn} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: isAdmin ? '1fr 1fr' : '1fr', gap: '10px' }}>
                    {isAdmin && (
                      <label className="field-label">
                        {tr('Branch', 'الفرع')}
                        <select
                          className="pill-input"
                          value={srForm.branchId}
                          onChange={(e) => {
                            setSrForm((p) => ({ ...p, branchId: e.target.value, purchaseId: '' }));
                            setSrLines([]);
                          }}
                        >
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="field-label">
                      {tr('Supplier', 'المورد')}
                      <select
                        className="pill-input"
                        value={srForm.supplierId}
                        onChange={(e) => setSrForm((p) => ({ ...p, supplierId: e.target.value }))}
                        required
                      >
                        <option value="">{tr('Select supplier...', 'اختر المورد...')}</option>
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <label className="field-label">
                      {tr('Return Reason', 'سبب المرتجع')}
                      <select
                        className="pill-input"
                        value={srForm.reason}
                        onChange={(e) => setSrForm((p) => ({ ...p, reason: e.target.value }))}
                      >
                        {RETURN_REASONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {tr(r.en, r.ar)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field-label">
                      {tr('Linked Purchase Order (optional)', 'أمر شراء مرتبط (اختياري)')}
                      <select
                        className="pill-input"
                        value={srForm.purchaseId}
                        onChange={(e) => setSrForm((p) => ({ ...p, purchaseId: e.target.value }))}
                      >
                        <option value="">{tr('None', 'بدون')}</option>
                        {purchases
                          .filter((po) => !srForm.branchId || Number(po.branchId) === Number(srForm.branchId))
                          .slice(0, 30)
                          .map((po) => (
                            <option key={po.id} value={po.id}>
                              PO #{po.id} — {po.supplier || po.supplierName || 'Supplier'} ({po.status})
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <label className="field-label" style={{ flex: 2, minWidth: '200px' }}>
                      {tr('Batch to Return', 'الدفعة المرتجعة')}
                      <select
                        className="pill-input"
                        value={srPickBatchId}
                        onChange={(e) => setSrPickBatchId(e.target.value)}
                      >
                        <option value="">{tr('Select batch...', 'اختر الدفعة...')}</option>
                        {srBranchBatches.map((inv) => (
                          <option key={`${inv.branchId}-${inv.batchId}`} value={inv.batchId}>
                            {inv.medicineName} — {inv.batchNumber} (Avail: {inv.availableQuantity} · Exp {inv.expiryDate})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field-label" style={{ width: '90px' }}>
                      {tr('Qty', 'الكمية')}
                      <input
                        className="pill-input"
                        type="number"
                        min={1}
                        value={srPickQty}
                        onChange={(e) => setSrPickQty(e.target.value)}
                      />
                    </label>
                    <Button type="button" variant="secondary" size="sm" onClick={addSupplierReturnLine} disabled={!srPickBatchId}>
                      <Plus size={14} /> {tr('Add', 'إضافة')}
                    </Button>
                  </div>

                  {srLines.length > 0 && (
                    <div className="table-scroll">
                      <table className="clean-table">
                        <thead>
                          <tr>
                            <th>{tr('Batch', 'الدفعة')}</th>
                            <th>{tr('Qty', 'الكمية')}</th>
                            <th>{tr('Unit Cost', 'التكلفة')}</th>
                            <th>{tr('Total', 'الإجمالي')}</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {srLines.map((l, idx) => (
                            <tr key={l.batchId}>
                              <td>
                                <div style={{ fontWeight: 700 }}>{l.medicineName}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{l.batchNumber}</div>
                              </td>
                              <td>{l.quantity}</td>
                              <td>{fmtEgp(l.unitCost)}</td>
                              <td style={{ fontWeight: 700 }}>{fmtEgp(l.quantity * l.unitCost)}</td>
                              <td>
                                <button
                                  type="button"
                                  onClick={() => setSrLines((prev) => prev.filter((_, i) => i !== idx))}
                                  style={{ background: 'none', border: 'none', color: '#fb7185', cursor: 'pointer' }}
                                  aria-label="Remove item"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <label className="field-label">
                    {tr('Notes (optional)', 'ملاحظات (اختياري)')}
                    <input
                      className="pill-input"
                      value={srForm.notes}
                      onChange={(e) => setSrForm((p) => ({ ...p, notes: e.target.value }))}
                      placeholder={tr('Credit note reference or courier info...', 'رقم إشعار الخصم أو تفاصيل الشحن...')}
                    />
                  </label>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                    <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                      {tr('Cancel', 'إلغاء')}
                    </Button>
                    <Button type="submit" variant="primary" disabled={submitting || srLines.length === 0}>
                      {submitting ? tr('Submitting...', 'جاري التسجيل...') : tr('Confirm Return to Supplier', 'تأكيد المرتجع للمورد')}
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
