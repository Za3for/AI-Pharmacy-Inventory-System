import { useEffect, useRef, useState } from 'react';
import { Layers, Pencil, Plus, Trash2, X } from 'lucide-react';
import { createMedicine, getMedicines, updateMedicine } from '../services/pharmacyApi';
import { createMedicineUom, deleteMedicineUom, getMedicineUoms } from '../services/inventoryApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, ModalPortal, PageHeader } from '../components/ui';

const PAGE_LIMIT = 5;

export default function Medicines() {
  const { tr } = usePreferences();
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', genericName: '', category: '', unit: 'Box', minThreshold: 15 });
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', genericName: '', category: '', unit: 'Box', minThreshold: 15, removalDaysBeforeExpiry: 0, barcode: '' });
  const [savingEdit, setSavingEdit] = useState(false);
  const [uomTarget, setUomTarget] = useState(null);
  const [uoms, setUoms] = useState([]);
  const [uomLoading, setUomLoading] = useState(false);
  const [uomError, setUomError] = useState('');
  const [uomForm, setUomForm] = useState({ uom_name: 'Carton', conversion_factor: 12, barcode: '', is_purchase_default: true, is_sale_default: false });
  const [savingUom, setSavingUom] = useState(false);

  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const canEditCatalog = isAdmin || ['manager', 'branch_manager', 'inventory_staff'].includes(user?.role);
  const canDeleteUom = isAdmin || ['manager', 'branch_manager'].includes(user?.role);
  const reqSeqRef = useRef(0);

  const fetchCatalog = (targetPage = page, targetSearch = search, targetCategory = category) => {
    const seq = ++reqSeqRef.current;
    return getMedicines({ page: targetPage, limit: PAGE_LIMIT, search: targetSearch, category: targetCategory })
      .then((res) => {
        if (seq !== reqSeqRef.current) return;
        setItems(res.items || []);
        setCategories((prev) => {
          if (prev.length > 0) return prev;
          const seen = new Set();
          const cleaned = [];
          for (const raw of res.categories || []) {
            if (typeof raw !== 'string') continue;
            const trimmed = raw.trim();
            if (trimmed.length < 3 || !/[A-Za-z\u0600-\u06FF]{2,}/.test(trimmed)) continue;
            const key = trimmed.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            cleaned.push(trimmed);
          }
          return cleaned.sort((a, b) => a.localeCompare(b)).slice(0, 150);
        });
        setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
      })
      .catch((err) => {
        if (seq === reqSeqRef.current) setError(err.message);
      })
      .finally(() => {
        if (seq === reqSeqRef.current) setLoading(false);
      });
  };

  useEffect(() => {
    const delay = search ? 300 : 0;
    const timer = setTimeout(() => {
      fetchCatalog(page, search, category);
    }, delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search, category]);

  useEffect(() => {
    if (!editTarget && !uomTarget) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !savingEdit && !savingUom) {
        setEditTarget(null);
        setUomTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editTarget, savingEdit, uomTarget, savingUom]);

  const openUomModal = async (med) => {
    setUomError('');
    setUomTarget(med);
    setUomLoading(true);
    try {
      const res = await getMedicineUoms(med.id);
      setUoms(res.items || []);
    } catch (err) {
      setUomError(err.message || 'Failed to load units of measure.');
    } finally {
      setUomLoading(false);
    }
  };

  const handleAddUom = async (e) => {
    e.preventDefault();
    if (!uomTarget || savingUom) return;
    setSavingUom(true);
    setUomError('');
    try {
      await createMedicineUom(uomTarget.id, {
        uom_name: uomForm.uom_name.trim(),
        conversion_factor: Number(uomForm.conversion_factor),
        barcode: uomForm.barcode.trim() || null,
        is_purchase_default: uomForm.is_purchase_default,
        is_sale_default: uomForm.is_sale_default,
      });
      setUomForm({ uom_name: '', conversion_factor: 1, barcode: '', is_purchase_default: false, is_sale_default: false });
      const res = await getMedicineUoms(uomTarget.id);
      setUoms(res.items || []);
    } catch (err) {
      setUomError(err.message || 'Failed to add UoM.');
    } finally {
      setSavingUom(false);
    }
  };

  const handleDeleteUom = async (uomId) => {
    if (!uomTarget) return;
    setUomError('');
    try {
      await deleteMedicineUom(uomId);
      const res = await getMedicineUoms(uomTarget.id);
      setUoms(res.items || []);
    } catch (err) {
      setUomError(err.message || 'Failed to delete UoM.');
    }
  };

  const openEditMedicine = (med) => {
    setError('');
    setEditTarget(med);
    setEditForm({
      name: med.name || '',
      genericName: med.genericName === '—' ? '' : (med.genericName || ''),
      category: med.category || categories[0] || '',
      unit: med.unit || 'Box',
      minThreshold: med.minThreshold ?? 10,
      removalDaysBeforeExpiry: med.removalDaysBeforeExpiry ?? 0,
      barcode: med.barcode || '',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTarget || savingEdit) return;
    setSavingEdit(true);
    setError('');
    try {
      await updateMedicine(editTarget.id, editForm);
      setEditTarget(null);
      await fetchCatalog(page, search, category);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      await createMedicine(form);
      setForm({ name: '', genericName: '', category: '', unit: 'Box', minThreshold: 15 });
      setShowForm(false);
      setPage(1);
      await fetchCatalog(1, search, category);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={tr('Medicines', 'الأدوية')}
        action={
          isAdmin && (
            <Button onClick={() => setShowForm((v) => !v)}>
              <Plus size={16} /> {showForm ? tr('Cancel', 'إلغاء') : tr('Add Medicine', 'إضافة دواء')}
            </Button>
          )
        }
      />

      {showForm && (
        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 700 }}>{tr('New Medicine', 'دواء جديد')}</h3>
          <form onSubmit={handleAdd} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
            <input aria-label={tr('Brand name', 'الاسم التجاري')} placeholder={tr('Brand name *', 'الاسم التجاري *')} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="pill-input" />
            <input aria-label={tr('Generic name', 'الاسم العلمي')} placeholder={tr('Generic name', 'الاسم العلمي')} value={form.genericName} onChange={(e) => setForm({ ...form, genericName: e.target.value })} className="pill-input" />
            {categories.length > 0 ? (
              <select
                aria-label={tr('Category', 'التصنيف')}
                value={form.category || categories[0]}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="pill-input"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            ) : (
              <input aria-label={tr('Category', 'التصنيف')} placeholder={tr('Category', 'التصنيف')} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="pill-input" />
            )}
            <input aria-label={tr('Unit', 'الوحدة')} placeholder={tr('Unit (Box/Pen)', 'الوحدة (علبة/قلم)')} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="pill-input" />
            <input aria-label={tr('Minimum threshold', 'الحد الأدنى')} type="number" min="0" placeholder={tr('Min threshold', 'الحد الأدنى')} value={form.minThreshold} onChange={(e) => setForm({ ...form, minThreshold: e.target.value })} className="pill-input" />
            <div>
              <Button type="submit" disabled={saving}>{saving ? tr('Saving...', 'جاري الحفظ...') : tr('Save Medicine', 'حفظ الدواء')}</Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <div style={{ flex: '1 1 240px', maxWidth: '320px' }}>
            <label htmlFor="med-search" style={{ display: 'block', marginBottom: '6px', color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 600 }}>
              {tr('Search brand or generic', 'ابحث بالاسم التجاري أو العلمي')}
            </label>
            <input
              id="med-search"
              type="text"
              value={search}
              onChange={(e) => {
                setLoading(true);
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder={tr('e.g. Paracetamol or Panadol', 'مثال: Paracetamol أو Panadol')}
              className="pill-input"
            />
          </div>

          <div style={{ flex: '0 1 220px' }}>
            <label htmlFor="med-cat" style={{ display: 'block', marginBottom: '6px', color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 600 }}>
              {tr('Category', 'التصنيف')}
            </label>
            <select
              id="med-cat"
              value={category}
              onChange={(e) => {
                setLoading(true);
                setPage(1);
                setCategory(e.target.value);
              }}
              className="pill-input"
            >
              <option value="">{tr('All Categories', 'كل التصنيفات')}</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
        </div>

        <AsyncState loading={loading} error={error} empty={!loading && items.length === 0} emptyMessage={tr('No medicines match your filters.', 'لا توجد أدوية مطابقة للبحث.')}>
          <div className="table-scroll">
            <table className="clean-table" style={{ fontSize: '12.5px' }}>
              <thead>
                <tr>
                  <th>{tr('Medicine', 'الدواء')}</th>
                  <th>{tr('Barcode', 'الباركود')}</th>
                  <th>{tr('Category', 'التصنيف')}</th>
                  <th>{tr('Price', 'السعر')}</th>
                  <th>{tr('Min', 'الحد الأدنى')}</th>
                  <th>{isAdmin ? tr('Network Stock', 'رصيد الشبكة') : tr('Branch Stock', 'رصيد الفرع')}</th>
                  {canEditCatalog && <th>{tr('Action', 'إجراء')}</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <tr key={m.id}>
                    <td style={{ maxWidth: '220px' }}>
                      <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{m.name}</div>
                      {m.genericName && (
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', overflowWrap: 'anywhere' }}>
                          {m.genericName}
                        </div>
                      )}
                    </td>
                    <td style={{ fontFamily: 'monospace', fontSize: '11.5px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{m.barcode || '—'}</td>
                    <td style={{ maxWidth: '140px', overflowWrap: 'anywhere' }}>{m.category}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{m.unitPrice > 0 ? `EGP ${m.unitPrice.toLocaleString()}` : '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{m.minThreshold} {m.unit}</td>
                    <td>
                      <span style={{ fontWeight: 700, color: m.totalStock <= m.minThreshold ? '#fb7185' : '#34d399', whiteSpace: 'nowrap' }}>
                        {m.totalStock.toLocaleString()} {m.unit}
                      </span>
                      {m.branchCount > 0 && (
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginInlineStart: '4px', whiteSpace: 'nowrap' }}>
                          ({m.branchCount} {m.branchCount === 1 ? tr('branch', 'فرع') : tr('branches', 'فروع')})
                        </span>
                      )}
                    </td>
                    {canEditCatalog && (
                      <td>
                        <div style={{ display: 'flex', gap: '5px', flexWrap: 'nowrap' }}>
                          <Button
                            variant="secondary"
                            style={{ padding: '4px 8px', fontSize: '11.5px' }}
                            onClick={() => openEditMedicine(m)}
                            aria-label={tr(`Edit ${m.name}`, `تعديل ${m.name}`)}
                          >
                            <Pencil size={12} /> {tr('Edit', 'تعديل')}
                          </Button>
                          <Button
                            variant="secondary"
                            style={{ padding: '4px 8px', fontSize: '11.5px' }}
                            onClick={() => openUomModal(m)}
                            aria-label={tr(`Units for ${m.name}`, `وحدات القياس لـ ${m.name}`)}
                          >
                            <Layers size={12} /> {tr('UoM', 'الوحدات')}
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              {tr(
                `Page ${pagination.page} of ${pagination.totalPages} (${pagination.total} medicines)`,
                `صفحة ${pagination.page} من ${pagination.totalPages} (${pagination.total} دواء)`,
              )}
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => {
                  setLoading(true);
                  setPage((p) => Math.max(1, p - 1));
                }}
              >
                {tr('Previous', 'السابق')}
              </Button>
              <Button
                variant="secondary"
                disabled={page >= pagination.totalPages}
                onClick={() => {
                  setLoading(true);
                  setPage((p) => p + 1);
                }}
              >
                {tr('Next', 'التالي')}
              </Button>
            </div>
          </div>
        </AsyncState>
      </Card>

      {editTarget && (
        <ModalPortal>
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr('Edit Medicine', 'تعديل الدواء')}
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
          onClick={() => !savingEdit && setEditTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '480px',
              borderRadius: '20px',
              background: 'linear-gradient(145deg, rgba(17, 25, 45, 0.96) 0%, rgba(10, 16, 30, 0.98) 100%)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.75)',
              padding: '24px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#f8fafc' }}>
                {tr('Edit Medicine', 'تعديل بيانات الدواء')}
              </h3>
              <button
                type="button"
                aria-label={tr('Close', 'إغلاق')}
                onClick={() => !savingEdit && setEditTarget(null)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label htmlFor="edit-med-name" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {tr('Brand Name *', 'الاسم التجاري *')}
                </label>
                <input id="edit-med-name" required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="field-input" />
              </div>
              <div>
                <label htmlFor="edit-med-gen" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {tr('Generic Name', 'الاسم العلمي')}
                </label>
                <input id="edit-med-gen" value={editForm.genericName} onChange={(e) => setEditForm({ ...editForm, genericName: e.target.value })} className="field-input" />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label htmlFor="edit-med-cat" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {tr('Category', 'التصنيف')}
                  </label>
                  <select id="edit-med-cat" value={editForm.category} onChange={(e) => setEditForm({ ...editForm, category: e.target.value })} className="field-input">
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-med-unit" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {tr('Unit', 'الوحدة')}
                  </label>
                  <input id="edit-med-unit" required value={editForm.unit} onChange={(e) => setEditForm({ ...editForm, unit: e.target.value })} className="field-input" />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label htmlFor="edit-med-min" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {tr('Min Threshold', 'الحد الأدنى')}
                  </label>
                  <input id="edit-med-min" type="number" min="0" required value={editForm.minThreshold} onChange={(e) => setEditForm({ ...editForm, minThreshold: e.target.value })} className="field-input" />
                </div>
                <div>
                  <label htmlFor="edit-med-bc" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {tr('Barcode', 'الباركود')}
                  </label>
                  <input id="edit-med-bc" value={editForm.barcode} onChange={(e) => setEditForm({ ...editForm, barcode: e.target.value })} className="field-input" />
                </div>
              </div>
              <div>
                <label htmlFor="edit-med-rem" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {tr('Shelf Removal Days Before Expiry (0 = disabled)', 'أيام السحب من الرف قبل الانتهاء (0 = معطّل)')}
                </label>
                <input
                  id="edit-med-rem"
                  type="number"
                  min="0"
                  max="365"
                  value={editForm.removalDaysBeforeExpiry}
                  onChange={(e) => setEditForm({ ...editForm, removalDaysBeforeExpiry: e.target.value })}
                  className="field-input"
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <Button type="button" variant="secondary" disabled={savingEdit} onClick={() => setEditTarget(null)}>
                  {tr('Cancel', 'إلغاء')}
                </Button>
                <Button type="submit" disabled={savingEdit}>
                  {savingEdit ? tr('Saving...', 'جاري الحفظ...') : tr('Save Changes', 'حفظ التعديلات')}
                </Button>
              </div>
            </form>
          </div>
        </div>
        </ModalPortal>
      )}

      {uomTarget && (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={tr('Units of Measure', 'وحدات القياس')}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(2, 6, 23, 0.72)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
              zIndex: 1200,
            }}
            onClick={() => !savingUom && setUomTarget(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: '580px',
                maxHeight: '88vh',
                overflowY: 'auto',
                borderRadius: '20px',
                background: 'var(--surface-1)',
                border: '1px solid var(--border-strong)',
                boxShadow: '0 24px 60px rgba(0, 0, 0, 0.65)',
                padding: '22px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                    <Layers size={16} style={{ verticalAlign: 'middle', marginInlineEnd: '6px' }} />
                    {tr('Units of Measure (UoM)', 'وحدات القياس والتحويل')} — {uomTarget.name}
                  </h3>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {tr('Base stock unit:', 'الوحدة الأساسية في المخزون:')} <strong>{uomTarget.unit}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={tr('Close', 'إغلاق')}
                  onClick={() => !savingUom && setUomTarget(null)}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={18} />
                </button>
              </div>

              {uomError && (
                <div style={{ marginBottom: '10px', padding: '8px 12px', borderRadius: '10px', background: 'rgba(244,63,94,0.14)', color: '#fda4af', fontSize: '12.5px' }}>
                  {uomError}
                </div>
              )}

              {uomLoading ? (
                <div style={{ padding: '14px', fontSize: '13px', color: 'var(--text-muted)' }}>{tr('Loading UoMs...', 'جاري التحميل...')}</div>
              ) : uoms.length === 0 ? (
                <div style={{ padding: '12px', fontSize: '12.5px', color: 'var(--text-muted)', background: 'var(--bg-muted)', borderRadius: '10px', marginBottom: '12px' }}>
                  {tr('No pack/conversion units configured yet.', 'لا توجد وحدات قياس إضافية لهذا الدواء بعد.')}
                </div>
              ) : (
                <div className="table-scroll" style={{ marginBottom: '14px' }}>
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>{tr('Unit Name', 'اسم الوحدة')}</th>
                        <th>{tr('Conversion', 'التحويل')}</th>
                        <th>{tr('Pack Barcode', 'باركود العبوة')}</th>
                        <th>{tr('Defaults', 'الافتراضي')}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {uoms.map((u) => (
                        <tr key={u.uom_id}>
                          <td style={{ fontWeight: 700 }}>{u.uom_name}</td>
                          <td>1 = {u.conversion_factor} {uomTarget.unit}</td>
                          <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{u.barcode || '—'}</td>
                          <td style={{ fontSize: '11.5px' }}>
                            {[u.is_purchase_default ? tr('Purchase', 'شراء') : null, u.is_sale_default ? tr('Sale', 'بيع') : null]
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </td>
                          <td>
                            {canDeleteUom && (
                              <button
                                type="button"
                                onClick={() => handleDeleteUom(u.uom_id)}
                                style={{ background: 'none', border: 'none', color: '#fb7185', cursor: 'pointer' }}
                                aria-label={tr('Delete UoM', 'حذف الوحدة')}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <form onSubmit={handleAddUom} style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '1px solid var(--border-soft)', paddingTop: '12px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 700 }}>{tr('Add Conversion Unit', 'إضافة وحدة تحويل جديدة')}</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <input
                    className="field-input"
                    required
                    placeholder={tr('Unit name (e.g. Carton)', 'اسم الوحدة (مثال: كرتونة)')}
                    value={uomForm.uom_name}
                    onChange={(e) => setUomForm((p) => ({ ...p, uom_name: e.target.value }))}
                  />
                  <input
                    className="field-input"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder={tr(`Base units per pack (${uomTarget.unit})`, `عدد الوحدات (${uomTarget.unit})`)}
                    value={uomForm.conversion_factor}
                    onChange={(e) => setUomForm((p) => ({ ...p, conversion_factor: e.target.value }))}
                  />
                </div>
                <input
                  className="field-input"
                  placeholder={tr('Optional pack/carton EAN-13 barcode', 'باركود الكرتونة/العبوة (اختياري)')}
                  value={uomForm.barcode}
                  onChange={(e) => setUomForm((p) => ({ ...p, barcode: e.target.value }))}
                />
                <div style={{ display: 'flex', gap: '14px', fontSize: '12.5px', flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={uomForm.is_purchase_default}
                      onChange={(e) => setUomForm((p) => ({ ...p, is_purchase_default: e.target.checked }))}
                    />
                    {tr('Purchase Default', 'افتراضي للشراء')}
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={uomForm.is_sale_default}
                      onChange={(e) => setUomForm((p) => ({ ...p, is_sale_default: e.target.checked }))}
                    />
                    {tr('Sale Default', 'افتراضي للبيع')}
                  </label>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <Button type="button" variant="secondary" onClick={() => setUomTarget(null)}>
                    {tr('Close', 'إغلاق')}
                  </Button>
                  <Button type="submit" disabled={savingUom}>
                    <Plus size={14} /> {savingUom ? tr('Adding...', 'جاري الإضافة...') : tr('Add UoM', 'إضافة الوحدة')}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
