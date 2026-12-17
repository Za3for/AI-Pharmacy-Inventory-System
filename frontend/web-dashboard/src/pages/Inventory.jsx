import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRightLeft, FileSpreadsheet, PackageX, Printer, RotateCcw, Undo2 } from 'lucide-react';
import {
  createSupplierReturn,
  getDeadStockItems,
  getInventory,
  getReturnWindowBatches,
} from '../services/inventoryApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { createTransfer, getBranches, getSuppliers } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, ModalPortal, PageHeader, StatusBadge } from '../components/ui';
import { daysUntil } from '../utils/dateUtils';
import { printBarcodeSticker } from '../utils/printReceipt';
import InventoryImportModal from '../components/InventoryImportModal';

const EXPIRY_WARNING_DAYS = 30;
const INV_PAGE_SIZE = 20;

export default function Inventory() {
  const { tr, lang } = usePreferences();
  const isAdmin = canManageAdmin(getUser());
  const canImport = ['admin', 'manager', 'inventory_staff', 'central_management', 'system_admin', 'branch_manager'].includes(getUser()?.role);
  const [importOpen, setImportOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState('all'); // 'all' | 'returnWindow' | 'deadStock'
  const [items, setItems] = useState([]);
  const [returnWindowItems, setReturnWindowItems] = useState([]);
  const [deadStockItems, setDeadStockItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [branches, setBranches] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [specialLoading, setSpecialLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState(searchParams.get('q') || '');

  // Action modal state ('return' | 'transfer' | null)
  const [actionModal, setActionModal] = useState(null);
  const [actionQty, setActionQty] = useState(1);
  const [actionSupplierId, setActionSupplierId] = useState('');
  const [actionDestBranchId, setActionDestBranchId] = useState('');
  const [actionNotes, setActionNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    getBranches()
      .then((res) => setBranches(res.items || []))
      .catch(() => {});
    getSuppliers()
      .then((res) => setSuppliers(res.items || []))
      .catch(() => {});
  }, []);

  const qParam = searchParams.get('q') || '';
  const [prevQParam, setPrevQParam] = useState(qParam);
  if (prevQParam !== qParam) {
    setPrevQParam(qParam);
    setSearch(qParam);
    setPage(1);
  }

  const loadSpecialLists = useCallback(async () => {
    setSpecialLoading(true);
    try {
      const params = branchId ? { branchId } : {};
      const [rwRes, dsRes] = await Promise.all([
        getReturnWindowBatches(params),
        getDeadStockItems(params),
      ]);
      setReturnWindowItems(rwRes.items || []);
      setDeadStockItems(dsRes.items || []);
    } catch {
      // Keep existing lists if background special fetch fails
    } finally {
      setSpecialLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    let active = true;
    const params = branchId ? { branchId } : {};
    Promise.all([
      getReturnWindowBatches(params),
      getDeadStockItems(params),
    ])
      .then(([rwRes, dsRes]) => {
        if (!active) return;
        setReturnWindowItems(rwRes.items || []);
        setDeadStockItems(dsRes.items || []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSpecialLoading(false);
      });
    return () => {
      active = false;
    };
  }, [branchId]);

  const loadMainInventory = useCallback(
    (activeRef = { current: true }) => {
      setError('');
      setLoading(true);
      getInventory({
        ...(branchId ? { branchId } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
        page,
        limit: INV_PAGE_SIZE,
      })
        .then((data) => {
          if (!activeRef.current) return;
          const list = data.items || [];
          setItems(list);
          setPagination(
            data.pagination || {
              page,
              totalPages: Math.max(1, Math.ceil(list.length / INV_PAGE_SIZE)),
              total: list.length,
            },
          );
        })
        .catch((err) => {
          if (!activeRef.current) return;
          setError(err.message);
        })
        .finally(() => {
          if (activeRef.current) setLoading(false);
        });
    },
    [branchId, search, page],
  );

  useEffect(() => {
    const activeRef = { current: true };
    const delay = search.trim() ? 300 : 0;
    const timer = setTimeout(() => {
      loadMainInventory(activeRef);
    }, delay);
    return () => {
      activeRef.current = false;
      clearTimeout(timer);
    };
  }, [loadMainInventory, search]);

  const filteredSpecialItems = useMemo(() => {
    const source = tab === 'returnWindow' ? returnWindowItems : deadStockItems;
    const q = search.trim().toLowerCase();
    if (!q) return source;
    return source.filter((item) => {
      const name = String(item.medicineName || item.medicine_name || '').toLowerCase();
      const batch = String(item.batchNumber || item.batch_number || '').toLowerCase();
      const branch = String(item.branchName || item.branch_name || '').toLowerCase();
      return name.includes(q) || batch.includes(q) || branch.includes(q);
    });
  }, [tab, returnWindowItems, deadStockItems, search]);

  const specialSummary = useMemo(() => {
    const totalCapital = filteredSpecialItems.reduce(
      (sum, it) =>
        sum + Number(it.tiedCapital ?? Number(it.quantity || 0) * Number(it.purchasePrice || it.purchase_price || 0)),
      0,
    );
    const totalUnits = filteredSpecialItems.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
    return {
      count: filteredSpecialItems.length,
      totalUnits,
      totalCapital: Number(totalCapital.toFixed(2)),
    };
  }, [filteredSpecialItems]);

  const totalPages = Math.max(1, Number(pagination.totalPages || 1));
  const safePage = Math.min(page, totalPages);
  const totalRecords = Number(pagination.total ?? items.length);
  const paged = items;

  const openActionModal = (type, item) => {
    setError('');
    setNotice('');
    setActionModal({ type, item });
    setActionQty(Math.max(1, Math.min(Number(item.availableQuantity ?? item.quantity ?? 1), Number(item.quantity || 1))));
    setActionSupplierId(suppliers[0]?.id ? String(suppliers[0].id) : '');
    const otherBranches = branches.filter((b) => Number(b.id) !== Number(item.branchId || item.branch_id));
    setActionDestBranchId(otherBranches[0]?.id ? String(otherBranches[0].id) : '');
    setActionNotes(
      type === 'return'
        ? tab === 'returnWindow'
          ? 'Distributor return window (90-180d)'
          : 'Dead stock return to distributor'
        : tab === 'returnWindow'
          ? 'Transfer near-expiry batch to active branch'
          : 'Rebalance dead stock to active branch',
    );
  };

  const handleSubmitAction = async (e) => {
    e.preventDefault();
    if (!actionModal || submitting) return;
    const { type, item } = actionModal;
    const maxQty = Number(item.availableQuantity ?? item.quantity ?? 0);
    const qty = Number(actionQty || 0);
    if (!Number.isFinite(qty) || qty <= 0 || qty > maxQty) {
      setError(tr(`Quantity must be between 1 and ${maxQty}.`, `الكمية يجب أن تكون بين 1 و ${maxQty}.`));
      return;
    }

    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      if (type === 'return') {
        if (!actionSupplierId) {
          setError(tr('Please select a supplier.', 'يرجى اختيار المورد.'));
          setSubmitting(false);
          return;
        }
        await createSupplierReturn({
          branch_id: Number(item.branchId || item.branch_id),
          supplier_id: Number(actionSupplierId),
          reason: tab === 'returnWindow' ? 'near_expiry' : 'overstock',
          notes: actionNotes.trim() || null,
          items: [
            {
              batch_id: Number(item.batchId || item.batch_id),
              quantity: qty,
              ...(Number(item.purchasePrice || item.purchase_price) >= 0
                ? { unit_cost: Number(item.purchasePrice || item.purchase_price) }
                : {}),
            },
          ],
        });
        setNotice(
          tr(
            `Returned ${qty} unit(s) of ${item.medicineName || item.medicine_name} to supplier.`,
            `تم إرجاع ${qty} وحدة من ${item.medicineName || item.medicine_name} للمورد.`,
          ),
        );
      } else {
        if (!actionDestBranchId) {
          setError(tr('Please select a destination branch.', 'يرجى اختيار الفرع المستلم.'));
          setSubmitting(false);
          return;
        }
        await createTransfer({
          fromBranchId: Number(item.branchId || item.branch_id),
          toBranchId: Number(actionDestBranchId),
          batchId: Number(item.batchId || item.batch_id),
          quantity: qty,
          notes: actionNotes.trim(),
        });
        setNotice(
          tr(
            `Transfer created for ${qty} unit(s) of ${item.medicineName || item.medicine_name}.`,
            `تم إنشاء طلب تحويل لـ ${qty} وحدة من ${item.medicineName || item.medicine_name}.`,
          ),
        );
      }
      setActionModal(null);
      await Promise.all([loadSpecialLists()]);
      loadMainInventory({ current: true });
    } catch (err) {
      setError(err.message || tr('Action failed.', 'فشل تنفيذ العملية.'));
    } finally {
      setSubmitting(false);
    }
  };

  const renderExpiry = (date) => {
    const days = daysUntil(date);
    if (days < 0) return <StatusBadge status="expired" label={`${date} (${tr('Expired', 'منتهي')})`} />;
    if (days <= EXPIRY_WARNING_DAYS) return <StatusBadge status="warning" label={`${date} (${tr(`${days}d left`, `باقي ${days} يوم`)})`} />;
    if (days >= 90 && days <= 180) return <StatusBadge status="warning" label={`${date} (${tr(`${days}d`, `${days} يوم`)})`} />;
    return date;
  };

  const activeLoading = tab === 'all' ? loading : specialLoading && filteredSpecialItems.length === 0;
  const activeRows = tab === 'all' ? paged : filteredSpecialItems;

  return (
    <div>
      <PageHeader
        title={tr('Inventory', 'المخزون')}
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant={tab === 'all' ? 'primary' : 'secondary'} onClick={() => setTab('all')}>
              {tr('All Inventory', 'كل المخزون')}
            </Button>
            <Button variant={tab === 'returnWindow' ? 'primary' : 'secondary'} onClick={() => setTab('returnWindow')}>
              <RotateCcw size={14} /> {tr('Return Window (90–180d)', 'نافذة الإرجاع (90–180 يوم)')} ({returnWindowItems.length})
            </Button>
            <Button variant={tab === 'deadStock' ? 'primary' : 'secondary'} onClick={() => setTab('deadStock')}>
              <PackageX size={14} /> {tr('Dead Stock (>90d)', 'الراكد (>90 يوم)')} ({deadStockItems.length})
            </Button>
            {canImport && (
              <Button variant="secondary" onClick={() => setImportOpen(true)}>
                <FileSpreadsheet size={14} /> {tr('Import Excel / CSV', 'استيراد Excel / CSV')}
              </Button>
            )}
          </div>
        }
      />

      {notice && (
        <Card style={{ marginBottom: '14px', borderColor: 'rgba(16,185,129,0.45)', background: 'rgba(16,185,129,0.08)' }}>
          <div role="status" style={{ color: '#6ee7b7', fontSize: '13px', fontWeight: 600 }}>{notice}</div>
        </Card>
      )}
      {error && (
        <Card style={{ marginBottom: '14px', borderColor: 'rgba(244,63,94,0.45)', background: 'rgba(244,63,94,0.08)' }}>
          <div role="alert" style={{ color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{error}</div>
        </Card>
      )}

      {tab !== 'all' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '14px' }}>
          <Card>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
              {tab === 'returnWindow'
                ? tr('Batches in 90–180d Return Window', 'تشغيلات في نافذة الإرجاع (90–180 يوم)')
                : tr('Dead Stock Batches (>90d Idle)', 'تشغيلات راكدة (>90 يوم بدون حركة)')}
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px' }}>{specialSummary.count}</div>
          </Card>
          <Card>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
              {tr('Total Units', 'إجمالي الوحدات')}
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px' }}>{specialSummary.totalUnits}</div>
          </Card>
          <Card>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
              {tr('Tied Capital (At Cost)', 'رأس المال المجمد (بالتكلفة)')}
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', color: '#fbbf24' }}>
              EGP {specialSummary.totalCapital.toLocaleString()}
            </div>
          </Card>
        </div>
      )}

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
              {tr('Search medicine or batch', 'ابحث عن دواء أو دفعة')}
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
          loading={activeLoading}
          error={error}
          empty={!activeLoading && !error && activeRows.length === 0}
          emptyMessage={
            tab === 'returnWindow'
              ? tr('No batches currently inside the 90–180 day distributor return window.', 'لا توجد تشغيلات حالياً في نافذة الإرجاع (90–180 يوم).')
              : tab === 'deadStock'
                ? tr('No dead stock items (>90 days idle) found.', 'لا توجد أصناف راكدة (>90 يوم) حالياً.')
                : items.length === 0
                  ? tr('No inventory records found.', 'لا توجد سجلات مخزون.')
                  : tr('No medicines match your search.', 'لا توجد أدوية مطابقة للبحث.')
          }
        >
          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>{tr('Medicine', 'الدواء')}</th>
                  <th>{tr('Branch', 'الفرع')}</th>
                  <th>{tr('Batch', 'الدفعة')}</th>
                  <th>{tr('Expiry', 'تاريخ الانتهاء')}</th>
                  <th>{tr('Qty', 'الكمية')}</th>
                  {tab !== 'all' && <th>{tr('Tied Cost', 'التكلفة المجمدة')}</th>}
                  <th>{tr('Actions', 'إجراءات')}</th>
                </tr>
              </thead>
              <tbody>
                {activeRows.map((i) => {
                  const name = i.medicineName || i.medicine_name;
                  const bName = i.branchName || i.branch_name || `Branch #${i.branchId || i.branch_id}`;
                  const batchNum = i.batchNumber || i.batch_number;
                  const exp = String(i.expiryDate || i.expiry_date || '').slice(0, 10);
                  const qty = Number(i.quantity || 0);
                  const tied = Number(i.tiedCapital ?? qty * Number(i.purchasePrice || i.purchase_price || 0)).toFixed(2);
                  return (
                    <tr key={`${i.branchId || i.branch_id}-${i.medicineId || i.medicine_id}-${batchNum}-${i.batchId || i.batch_id || ''}`}>
                      <td style={{ fontWeight: 600 }}>{name}</td>
                      <td>{bName}</td>
                      <td>{batchNum}</td>
                      <td>{renderExpiry(exp)}</td>
                      <td style={{ fontWeight: 700, color: qty < (i.effectiveMinStock ?? i.minThreshold ?? 10) ? '#fb7185' : 'var(--text-primary)' }}>
                        {qty}
                      </td>
                      {tab !== 'all' && (
                        <td style={{ fontWeight: 700, color: '#fbbf24' }}>EGP {Number(tied).toLocaleString()}</td>
                      )}
                      <td>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {tab !== 'all' && ['admin', 'manager', 'inventory_staff', 'central_management', 'system_admin', 'branch_manager'].includes(getUser()?.role) && (
                            <>
                              <Button
                                variant="secondary"
                                style={{ padding: '4px 10px', fontSize: '12px' }}
                                onClick={() => openActionModal('return', i)}
                              >
                                <Undo2 size={13} /> {tr('Return', 'إرجاع للمورد')}
                              </Button>
                              <Button
                                variant="secondary"
                                style={{ padding: '4px 10px', fontSize: '12px' }}
                                onClick={() => openActionModal('transfer', i)}
                              >
                                <ArrowRightLeft size={13} /> {tr('Transfer', 'تحويل')}
                              </Button>
                            </>
                          )}
                          <Button
                            variant="secondary"
                            style={{ padding: '4px 10px', fontSize: '12px' }}
                            onClick={() =>
                              printBarcodeSticker({
                                medicineName: name,
                                batchNumber: batchNum,
                                barcode: i.barcode || '',
                                expiryDate: exp,
                                sellingPrice: i.sellingPrice || i.selling_price || 0,
                                lang,
                              })
                            }
                          >
                            <Printer size={13} /> {tr('Sticker', 'ستيكر')}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {tab === 'all' && totalRecords > INV_PAGE_SIZE && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                {tr(
                  `Page ${safePage} of ${totalPages} (${totalRecords} records)`,
                  `صفحة ${safePage} من ${totalPages} (${totalRecords} سجل)`,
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

      {actionModal && (
        <ModalPortal>
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1200,
              background: 'rgba(6, 10, 22, 0.72)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
            onClick={() => !submitting && setActionModal(null)}
          >
            <Card
              style={{
                width: '100%',
                maxWidth: '460px',
                background: 'var(--bg-shell)',
                borderColor: 'var(--border-subtle)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 style={{ margin: '0 0 6px', fontSize: '16px', fontWeight: 700 }}>
                {actionModal.type === 'return'
                  ? tr('Return Batch to Supplier', 'إرجاع التشغيلة للمورد')
                  : tr('Transfer Batch to Another Branch', 'تحويل التشغيلة لفرع آخر')}
              </h3>
              <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                {actionModal.item.medicineName || actionModal.item.medicine_name} — {tr('Batch', 'تشغيلة')}:{' '}
                {actionModal.item.batchNumber || actionModal.item.batch_number} ({tr('Available', 'متاح')}:{' '}
                {actionModal.item.availableQuantity ?? actionModal.item.quantity})
              </p>

              <form onSubmit={handleSubmitAction} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {actionModal.type === 'return' ? (
                  <div>
                    <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      {tr('Supplier', 'المورد')}
                    </label>
                    <select
                      className="pill-input"
                      value={actionSupplierId}
                      onChange={(e) => setActionSupplierId(e.target.value)}
                      required
                    >
                      <option value="">{tr('Select supplier...', 'اختر المورد...')}</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      {tr('Destination Branch', 'الفرع المستلم')}
                    </label>
                    <select
                      className="pill-input"
                      value={actionDestBranchId}
                      onChange={(e) => setActionDestBranchId(e.target.value)}
                      required
                    >
                      <option value="">{tr('Select branch...', 'اختر الفرع...')}</option>
                      {branches
                        .filter((b) => Number(b.id) !== Number(actionModal.item.branchId || actionModal.item.branch_id))
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {tr('Quantity', 'الكمية')}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={Number(actionModal.item.availableQuantity ?? actionModal.item.quantity ?? 1)}
                    className="pill-input"
                    value={actionQty}
                    onChange={(e) => setActionQty(e.target.value)}
                    required
                  />
                </div>

                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {tr('Notes / Reason', 'ملاحظات / السبب')}
                  </label>
                  <input
                    type="text"
                    className="pill-input"
                    value={actionNotes}
                    onChange={(e) => setActionNotes(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                  <Button type="button" variant="secondary" disabled={submitting} onClick={() => setActionModal(null)}>
                    {tr('Cancel', 'إلغاء')}
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting
                      ? tr('Submitting...', 'جاري التنفيذ...')
                      : actionModal.type === 'return'
                        ? tr('Confirm Return', 'تأكيد الإرجاع')
                        : tr('Create Transfer', 'إنشاء التحويل')}
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        </ModalPortal>
      )}
      <InventoryImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        branches={branches}
        defaultBranchId={branchId || (getUser()?.branchId ? String(getUser().branchId) : '')}
        onCommitted={() => {
          setNotice(tr('Opening stock imported successfully.', 'تم استيراد رصيد أول المدة بنجاح.'));
          setPage(1);
        }}
      />
    </div>
  );
}
