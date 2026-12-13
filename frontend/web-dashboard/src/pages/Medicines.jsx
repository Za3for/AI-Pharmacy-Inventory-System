import { useEffect, useRef, useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import { createMedicine, getMedicines, updateMedicine } from '../services/pharmacyApi';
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
  const [editForm, setEditForm] = useState({ name: '', genericName: '', category: '', unit: 'Box', minThreshold: 15, barcode: '' });
  const [savingEdit, setSavingEdit] = useState(false);

  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const canEditCatalog = isAdmin || ['manager', 'branch_manager', 'inventory_staff'].includes(user?.role);
  const reqSeqRef = useRef(0);

  const fetchCatalog = (targetPage = page, targetSearch = search, targetCategory = category) => {
    const seq = ++reqSeqRef.current;
    return getMedicines({ page: targetPage, limit: PAGE_LIMIT, search: targetSearch, category: targetCategory })
      .then((res) => {
        if (seq !== reqSeqRef.current) return;
        setItems(res.items || []);
        setCategories(res.categories || []);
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
    fetchCatalog(page, search, category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search, category]);

  useEffect(() => {
    if (!editTarget) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !savingEdit) setEditTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editTarget, savingEdit]);

  const openEditMedicine = (med) => {
    setError('');
    setEditTarget(med);
    setEditForm({
      name: med.name || '',
      genericName: med.genericName === '—' ? '' : (med.genericName || ''),
      category: med.category || categories[0] || '',
      unit: med.unit || 'Box',
      minThreshold: med.minThreshold ?? 10,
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
            <table className="clean-table">
              <thead>
                <tr>
                  <th>{tr('Medicine', 'الدواء')}</th>
                  <th>{tr('Generic', 'الاسم العلمي')}</th>
                  <th>{tr('Barcode (EAN-13)', 'الباركود')}</th>
                  <th>{tr('Category', 'التصنيف')}</th>
                  <th>{tr('Unit Price', 'سعر الوحدة')}</th>
                  <th>{tr('Min Threshold', 'الحد الأدنى')}</th>
                  <th>{isAdmin ? tr('Network Stock', 'رصيد الشبكة') : tr('Branch Stock', 'رصيد الفرع')}</th>
                  {canEditCatalog && <th>{tr('Action', 'إجراء')}</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <tr key={m.id}>
                    <td style={{ fontWeight: 600 }}>{m.name}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>{m.genericName}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: '12px', color: 'var(--text-secondary)' }}>{m.barcode || '—'}</td>
                    <td>{m.category}</td>
                    <td>{m.unitPrice > 0 ? `EGP ${m.unitPrice.toLocaleString()}` : '—'}</td>
                    <td>{m.minThreshold} {m.unit}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span style={{ fontWeight: 700, color: m.totalStock <= m.minThreshold ? '#fb7185' : '#34d399' }}>
                        {m.totalStock.toLocaleString()} {m.unit}
                      </span>
                      {m.branchCount > 0 && (
                        <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginInlineStart: '6px' }}>
                          ({m.branchCount} {m.branchCount === 1 ? tr('branch', 'فرع') : tr('branches', 'فروع')})
                        </span>
                      )}
                    </td>
                    {canEditCatalog && (
                      <td>
                        <Button
                          variant="secondary"
                          style={{ padding: '5px 10px', fontSize: '12px' }}
                          onClick={() => openEditMedicine(m)}
                          aria-label={tr(`Edit ${m.name}`, `تعديل ${m.name}`)}
                        >
                          <Pencil size={13} /> {tr('Edit', 'تعديل')}
                        </Button>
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
    </div>
  );
}
