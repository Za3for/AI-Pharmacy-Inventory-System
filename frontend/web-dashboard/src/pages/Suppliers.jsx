import { useEffect, useMemo, useState } from 'react';
import { Mail, MapPin, Pencil, Phone, Plus, Power, RefreshCw, Truck, User, X } from 'lucide-react';
import {
  createSupplier,
  getSuppliers,
  updateSupplier,
  updateSupplierStatus,
} from '../services/pharmacyApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, ModalPortal, PageHeader, StatusBadge } from '../components/ui';

const EMPTY_FORM = { name: '', contactPerson: '', phone: '', email: '', address: '' };

export default function Suppliers() {
  const { tr } = usePreferences();
  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const canEdit = isAdmin || ['manager', 'branch_manager', 'inventory_staff'].includes(user?.role);
  const canToggleStatus = isAdmin || ['manager', 'branch_manager'].includes(user?.role);

  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [savingEdit, setSavingEdit] = useState(false);
  const [togglingId, setTogglingId] = useState(null);

  const loadAll = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await getSuppliers();
      setSuppliers(res.items || []);
    } catch (err) {
      setError(err.message || 'Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    getSuppliers()
      .then((res) => {
        if (!active) return;
        setError('');
        setSuppliers(res.items || []);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load suppliers');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!editTarget) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !savingEdit) setEditTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editTarget, savingEdit]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.contactPerson || '').toLowerCase().includes(q) ||
        String(s.phone || '').toLowerCase().includes(q) ||
        String(s.email || '').toLowerCase().includes(q)
      );
    });
  }, [suppliers, search, statusFilter]);

  const activeCount = suppliers.filter((s) => s.status === 'active').length;

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await createSupplier(form);
      setForm(EMPTY_FORM);
      setShowForm(false);
      setNotice(tr('Supplier added successfully.', 'تمت إضافة المورد بنجاح.'));
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (sup) => {
    setError('');
    setEditTarget(sup);
    setEditForm({
      name: sup.name || '',
      contactPerson: sup.contactPerson || '',
      phone: sup.phone || '',
      email: sup.email || '',
      address: sup.address || '',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTarget || savingEdit) return;
    setSavingEdit(true);
    setError('');
    setNotice('');
    try {
      await updateSupplier(editTarget.id, editForm);
      setEditTarget(null);
      setNotice(tr('Supplier updated successfully.', 'تم تحديث بيانات المورد بنجاح.'));
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleStatus = async (sup) => {
    setTogglingId(sup.id);
    setError('');
    setNotice('');
    try {
      const nextActive = sup.status !== 'active';
      await updateSupplierStatus(sup.id, nextActive);
      setNotice(
        nextActive
          ? tr(`Supplier "${sup.name}" activated.`, `تم تفعيل المورد "${sup.name}".`)
          : tr(`Supplier "${sup.name}" deactivated.`, `تم تعطيل المورد "${sup.name}".`),
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title={tr('Suppliers Directory', 'دليل الموردين')}
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {canEdit && (
              <Button onClick={() => setShowForm((v) => !v)}>
                <Plus size={15} /> {showForm ? tr('Cancel', 'إلغاء') : tr('Add Supplier', 'إضافة مورد')}
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={loadAll}
              disabled={loading}
              aria-label={tr('Refresh suppliers', 'تحديث الموردين')}
            >
              <RefreshCw size={14} />
            </Button>
          </div>
        }
      />

      {notice && (
        <Card style={{ marginBottom: '14px', borderColor: 'rgba(16, 185, 129, 0.4)', background: 'rgba(16, 185, 129, 0.08)', padding: '12px 16px' }}>
          <div role="status" style={{ fontSize: '13px', fontWeight: 600, color: '#6ee7b7' }}>{notice}</div>
        </Card>
      )}

      {showForm && canEdit && (
        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 700 }}>{tr('New Supplier', 'مورد جديد')}</h3>
          <form onSubmit={handleCreate} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
            <input aria-label={tr('Supplier name', 'اسم المورد')} required placeholder={tr('Supplier name *', 'اسم المورد *')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="pill-input" />
            <input aria-label={tr('Contact person', 'مسؤول التواصل')} placeholder={tr('Contact person', 'مسؤول التواصل')} value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} className="pill-input" />
            <input aria-label={tr('Phone', 'الهاتف')} placeholder={tr('Phone', 'الهاتف')} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="pill-input" />
            <input aria-label={tr('Email', 'البريد الإلكتروني')} type="email" placeholder={tr('Email', 'البريد الإلكتروني')} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="pill-input" />
            <input aria-label={tr('Address', 'العنوان')} placeholder={tr('Address', 'العنوان')} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="pill-input" />
            <div>
              <Button type="submit" disabled={saving}>{saving ? tr('Saving...', 'جاري الحفظ...') : tr('Save Supplier', 'حفظ المورد')}</Button>
            </div>
          </form>
        </Card>
      )}

      <Card style={{ marginBottom: '16px', padding: '14px 18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Truck size={18} color="#38bdf8" />
            <span style={{ fontSize: '13.5px', fontWeight: 700 }}>
              {tr(`${suppliers.length} Total (${activeCount} Active)`, `${suppliers.length} مورد (${activeCount} نشط)`)}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <input
              type="text"
              aria-label={tr('Search suppliers', 'بحث في الموردين')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr('Search name, contact, phone...', 'بحث بالاسم، المسؤول، الهاتف...')}
              className="pill-input"
              style={{ width: '240px' }}
            />
            <select
              aria-label={tr('Filter by status', 'تصفية بالحالة')}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="pill-input"
              style={{ width: 'auto', minWidth: '140px' }}
            >
              <option value="all">{tr('All Statuses', 'كل الحالات')}</option>
              <option value="active">{tr('Active', 'نشط')}</option>
              <option value="inactive">{tr('Inactive', 'غير نشط')}</option>
            </select>
          </div>
        </div>
      </Card>

      <AsyncState
        loading={loading}
        error={error}
        empty={!loading && filtered.length === 0}
        emptyMessage={tr('No suppliers match your filter.', 'لا يوجد موردون مطابقون للبحث.')}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '16px' }}>
          {filtered.map((s) => {
            const isActive = s.status === 'active';
            return (
              <Card key={s.id} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>{s.name}</h3>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>#{s.id}</div>
                  </div>
                  <StatusBadge status={isActive ? 'active' : 'inactive'} label={isActive ? tr('Active', 'نشط') : tr('Inactive', 'معطل')} />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', color: 'var(--text-secondary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <User size={14} color="var(--text-muted)" />
                    <span>{s.contactPerson || '—'}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Phone size={14} color="var(--text-muted)" />
                    <span>{s.phone || '—'}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Mail size={14} color="var(--text-muted)" />
                    <span>{s.email || '—'}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <MapPin size={14} color="var(--text-muted)" />
                    <span>{s.address || '—'}</span>
                  </div>
                </div>

                {(canEdit || canToggleStatus) && (
                  <div style={{ display: 'flex', gap: '8px', marginTop: 'auto', paddingTop: '8px', borderTop: '1px solid var(--border-soft)' }}>
                    {canEdit && (
                      <Button variant="secondary" style={{ flex: 1, justifyContent: 'center', fontSize: '12px', padding: '7px 10px' }} onClick={() => openEdit(s)}>
                        <Pencil size={13} /> {tr('Edit', 'تعديل')}
                      </Button>
                    )}
                    {canToggleStatus && (
                      <Button
                        variant={isActive ? 'secondary' : 'success'}
                        disabled={togglingId === s.id}
                        style={{ flex: 1, justifyContent: 'center', fontSize: '12px', padding: '7px 10px' }}
                        onClick={() => handleToggleStatus(s)}
                      >
                        <Power size={13} /> {isActive ? tr('Deactivate', 'تعطيل') : tr('Activate', 'تفعيل')}
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </AsyncState>

      {editTarget && (
        <ModalPortal>
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr('Edit Supplier', 'تعديل المورد')}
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
              maxWidth: '460px',
              borderRadius: '20px',
              background: 'linear-gradient(145deg, rgba(17, 25, 45, 0.96) 0%, rgba(10, 16, 30, 0.98) 100%)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.75)',
              padding: '24px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#f8fafc' }}>
                {tr('Edit Supplier', 'تعديل بيانات المورد')}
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
                <label htmlFor="edit-sup-name" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {tr('Supplier Name *', 'اسم المورد *')}
                </label>
                <input id="edit-sup-name" required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="field-input" />
              </div>
              <div>
                <label htmlFor="edit-sup-contact" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {tr('Contact Person', 'مسؤول التواصل')}
                </label>
                <input id="edit-sup-contact" value={editForm.contactPerson} onChange={(e) => setEditForm({ ...editForm, contactPerson: e.target.value })} className="field-input" />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label htmlFor="edit-sup-phone" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {tr('Phone', 'الهاتف')}
                  </label>
                  <input id="edit-sup-phone" value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="field-input" />
                </div>
                <div>
                  <label htmlFor="edit-sup-email" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {tr('Email', 'البريد الإلكتروني')}
                  </label>
                  <input id="edit-sup-email" type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="field-input" />
                </div>
              </div>
              <div>
                <label htmlFor="edit-sup-addr" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {tr('Address', 'العنوان')}
                </label>
                <input id="edit-sup-addr" value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} className="field-input" />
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
