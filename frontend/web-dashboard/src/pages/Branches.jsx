import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Building2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  Trash2,
  User,
  Users as UsersIcon,
  X,
} from 'lucide-react';
import {
  createBranch,
  createUser,
  deleteBranch,
  getBranches,
  getRoles,
  updateBranch,
  updateBranchStatus,
} from '../services/pharmacyApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';

export default function Branches() {
  const { isRtl } = usePreferences();
  const currentUser = getUser();
  const isAdmin = canManageAdmin(currentUser);

  const [branches, setBranches] = useState([]);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [createInitialUser, setCreateInitialUser] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createdBranchId, setCreatedBranchId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', code: '', address: '', phone: '' });
  const [savingEdit, setSavingEdit] = useState(false);

  const [form, setForm] = useState({
    name: '',
    code: '',
    city: 'Cairo',
    address: '',
    managerName: '',
    phone: '',
    userEmail: '',
    userPassword: '',
    userRoleId: '',
  });

  const loadAll = () =>
    getBranches()
      .then((bRes) => {
        setBranches(bRes.items || []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    loadAll();
    if (isAdmin) {
      getRoles()
        .then((res) => {
          const list = (res.items || []).filter((r) => r.role_name !== 'admin');
          setRoles(list);
          if (list.length > 0) {
            setForm((prev) => ({ ...prev, userRoleId: prev.userRoleId || String(list[0].role_id) }));
          }
        })
        .catch(() => {});
    }
  }, [isAdmin]);

  const branchStats = useMemo(() => {
    const map = new Map();
    for (const b of branches) {
      map.set(String(b.id), {
        totalUnits: Number(b.totalUnits || 0),
        batches: Number(b.batchCount || 0),
        lowStock: Number(b.lowStockCount || 0),
      });
    }
    return map;
  }, [branches]);

  const networkTotals = useMemo(() => {
    let activeCount = 0;
    let totalStaff = 0;
    let totalUnits = 0;
    let totalLowStock = 0;
    for (const b of branches) {
      if (b.status === 'active') activeCount += 1;
      totalStaff += Number(b.userCount || 0);
      const s = branchStats.get(String(b.id));
      if (s) {
        totalUnits += s.totalUnits;
        totalLowStock += s.lowStock;
      }
    }
    return { activeCount, totalStaff, totalUnits, totalLowStock };
  }, [branches, branchStats]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setError('');
    setSaving(true);
    try {
      let branchId = createdBranchId;
      if (!branchId) {
        const created = await createBranch(form);
        branchId = created?.branch_id || null;
        if (branchId && createInitialUser) {
          setCreatedBranchId(branchId);
        }
      }
      if (createInitialUser && branchId) {
        await createUser({
          fullName: form.managerName.trim() || `${form.name.trim()} Staff`,
          email: form.userEmail.trim(),
          password: form.userPassword,
          roleId: form.userRoleId,
          branchId,
        });
      }
      setCreatedBranchId(null);
      setForm({
        name: '',
        code: '',
        city: 'Cairo',
        address: '',
        managerName: '',
        phone: '',
        userEmail: '',
        userPassword: '',
        userRoleId: roles[0]?.role_id ? String(roles[0].role_id) : '',
      });
      setCreateInitialUser(false);
      setShowForm(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (branch) => {
    setError('');
    setTogglingId(branch.id);
    try {
      await updateBranchStatus(branch.id, branch.status !== 'active');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingId(null);
    }
  };

  const openEditBranch = (branch) => {
    setError('');
    setEditTarget(branch);
    setEditForm({
      name: branch.name || '',
      code: branch.code || '',
      address: branch.address === '—' ? '' : (branch.address || ''),
      phone: branch.phone === '—' ? '' : (branch.phone || ''),
    });
  };

  const handleSaveEditBranch = async (e) => {
    e.preventDefault();
    if (!editTarget || savingEdit) return;
    setError('');
    setSavingEdit(true);
    try {
      await updateBranch(editTarget.id, editForm);
      setEditTarget(null);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  useEffect(() => {
    if (!editTarget && !deleteTarget) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (!savingEdit) setEditTarget(null);
        if (!deleting) setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editTarget, deleteTarget, savingEdit, deleting]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    setDeleting(true);
    try {
      await deleteBranch(deleteTarget.id);
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      setError(err.message);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={isRtl ? 'الفروع' : 'Branches'}
        action={
          isAdmin && (
            <Button onClick={() => setShowForm((v) => !v)}>
              <Plus size={16} /> {showForm ? (isRtl ? 'إلغاء' : 'Cancel') : (isRtl ? 'إضافة فرع' : 'Add Branch')}
            </Button>
          )
        }
      />

      {/* Top Glass Summary Strip */}
      {!loading && branches.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '14px',
            marginBottom: '18px',
          }}
        >
          <Card style={{ padding: '16px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                {isRtl ? 'إجمالي الفروع' : 'Total Branches'}
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
                {branches.length}
                <span style={{ fontSize: '12px', fontWeight: 600, color: '#10b981', marginInlineStart: '8px' }}>
                  {networkTotals.activeCount} {isRtl ? 'نشط' : 'active'}
                </span>
              </div>
            </div>
            <span
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                background: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.28)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#38bdf8',
              }}
            >
              <Building2 size={18} />
            </span>
          </Card>

          <Card style={{ padding: '16px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                {isRtl ? 'طاقم الفروع' : 'Assigned Staff'}
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
                {networkTotals.totalStaff}
              </div>
            </div>
            <span
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                background: 'rgba(139, 92, 246, 0.14)',
                border: '1px solid rgba(139, 92, 246, 0.28)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#a78bfa',
              }}
            >
              <UsersIcon size={18} />
            </span>
          </Card>

          <Card style={{ padding: '16px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                {isRtl ? 'إجمالي المخزون' : 'Network Units'}
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px', display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
                <span>{networkTotals.totalUnits.toLocaleString()}</span>
                {networkTotals.totalLowStock > 0 && (
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#f59e0b' }}>
                    {networkTotals.totalLowStock} {isRtl ? 'نواقص' : 'low'}
                  </span>
                )}
              </div>
            </div>
            <span
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                background: 'rgba(16, 185, 129, 0.14)',
                border: '1px solid rgba(16, 185, 129, 0.28)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#10b981',
              }}
            >
              <Boxes size={18} />
            </span>
          </Card>
        </div>
      )}

      {showForm && (
        <Card style={{ marginBottom: '18px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 700 }}>
            {isRtl ? 'إضافة فرع جديد' : 'New Branch'}
          </h3>
          <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <input placeholder={isRtl ? 'اسم الفرع *' : 'Branch name *'} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="field-input" />
            <input placeholder={isRtl ? 'الكود (مثال: BR-06)' : 'Code (e.g. BR-06)'} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="field-input" />
            <input placeholder={isRtl ? 'المدينة' : 'City'} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="field-input" />
            <input placeholder={isRtl ? 'العنوان' : 'Address'} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="field-input" />
            <input placeholder={isRtl ? 'اسم المدير' : 'Manager name'} value={form.managerName} onChange={(e) => setForm({ ...form, managerName: e.target.value })} className="field-input" />
            <input placeholder={isRtl ? 'رقم الهاتف' : 'Phone'} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="field-input" />

            <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
              <input
                id="create-branch-user"
                type="checkbox"
                checked={createInitialUser}
                onChange={(e) => setCreateInitialUser(e.target.checked)}
              />
              <label htmlFor="create-branch-user" style={{ fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                {isRtl ? 'إنشاء حساب موظف / مدير لهذا الفرع أيضاً' : 'Also create employee / manager user for this branch'}
              </label>
            </div>

            {createInitialUser && (
              <>
                <input
                  type="email"
                  required
                  placeholder={isRtl ? 'البريد الإلكتروني للمستخدم *' : 'User email *'}
                  value={form.userEmail}
                  onChange={(e) => setForm({ ...form, userEmail: e.target.value })}
                  className="field-input"
                />
                <input
                  type="password"
                  required
                  placeholder={isRtl ? 'كلمة المرور * (8 أحرف على الأقل، Aa1!)' : 'User password * (Min 8 chars, Aa1!)'}
                  value={form.userPassword}
                  onChange={(e) => setForm({ ...form, userPassword: e.target.value })}
                  className="field-input"
                />
                <select
                  value={form.userRoleId}
                  onChange={(e) => setForm({ ...form, userRoleId: e.target.value })}
                  className="field-input"
                >
                  {roles.map((r) => (
                    <option key={r.role_id} value={r.role_id}>
                      {r.role_name}
                    </option>
                  ))}
                </select>
              </>
            )}

            <div>
              <Button type="submit" disabled={saving}>{saving ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ الفرع' : 'Save Branch')}</Button>
            </div>
          </form>
        </Card>
      )}

      <AsyncState loading={loading} error={error} empty={!loading && branches.length === 0}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: '16px' }}>
          {branches.map((branch) => {
            const stats = branchStats.get(String(branch.id)) || { totalUnits: 0, batches: 0, lowStock: 0 };
            const isActive = branch.status === 'active';
            const isOwnBranch = currentUser?.branchId && Number(currentUser.branchId) === Number(branch.id);

            return (
              <Card
                key={branch.id}
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  padding: '20px',
                  border: isActive
                    ? '1px solid rgba(56, 189, 248, 0.2)'
                    : '1px solid rgba(148, 163, 184, 0.14)',
                }}
              >
                {/* Top Accent Glow Bar */}
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: '3px',
                    background: isActive
                      ? 'linear-gradient(90deg, #38bdf8 0%, #818cf8 55%, #10b981 100%)'
                      : 'linear-gradient(90deg, #475569, #334155)',
                  }}
                />

                <div>
                  {/* Card Header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '44px',
                          height: '44px',
                          borderRadius: '13px',
                          flexShrink: 0,
                          background: isActive
                            ? 'linear-gradient(135deg, rgba(56, 189, 248, 0.2), rgba(37, 99, 235, 0.25))'
                            : 'rgba(148, 163, 184, 0.1)',
                          border: '1px solid rgba(255, 255, 255, 0.12)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: isActive ? '#38bdf8' : '#94a3b8',
                        }}
                      >
                        <Building2 size={20} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <h3
                          style={{
                            margin: 0,
                            fontSize: '16.5px',
                            fontWeight: 800,
                            color: 'var(--text-primary)',
                            lineHeight: 1.25,
                          }}
                        >
                          {branch.name}
                        </h3>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                          <span
                            style={{
                              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: '6px',
                              background: 'rgba(255, 255, 255, 0.06)',
                              border: '1px solid rgba(255, 255, 255, 0.1)',
                              color: '#cbd5e1',
                            }}
                          >
                            {branch.code}
                          </span>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 600,
                              color: '#94a3b8',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <UsersIcon size={12} /> {branch.userCount} {isRtl ? 'موظف' : 'staff'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <StatusBadge status={branch.status} />
                  </div>

                  {/* Contact & Location Details */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '7px',
                      fontSize: '12.5px',
                      color: 'var(--text-secondary)',
                      marginBottom: '16px',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <MapPin size={14} color="#38bdf8" style={{ flexShrink: 0 }} />
                      <span>{branch.address || '—'}</span>
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <User size={14} color="#a78bfa" style={{ flexShrink: 0 }} />
                      <span>{branch.managerName}</span>
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Phone size={14} color="#10b981" style={{ flexShrink: 0 }} />
                      <span dir="ltr">{branch.phone || '—'}</span>
                    </span>
                  </div>

                  {/* 3-Tile Glass Mini Metrics */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      gap: '8px',
                      marginBottom: isAdmin ? '14px' : 0,
                    }}
                  >
                    <div
                      style={{
                        padding: '10px 8px',
                        borderRadius: '11px',
                        background: 'rgba(255, 255, 255, 0.035)',
                        border: '1px solid rgba(255, 255, 255, 0.07)',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '17px', fontWeight: 800, color: '#f8fafc' }}>
                        {stats.totalUnits.toLocaleString()}
                      </div>
                      <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {isRtl ? 'وحدة' : 'Units'}
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '10px 8px',
                        borderRadius: '11px',
                        background: 'rgba(255, 255, 255, 0.035)',
                        border: '1px solid rgba(255, 255, 255, 0.07)',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '17px', fontWeight: 800, color: '#38bdf8' }}>
                        {stats.batches}
                      </div>
                      <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {isRtl ? 'تشغيلة' : 'Batches'}
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '10px 8px',
                        borderRadius: '11px',
                        background: stats.lowStock > 0 ? 'rgba(244, 63, 94, 0.09)' : 'rgba(16, 185, 129, 0.08)',
                        border: stats.lowStock > 0 ? '1px solid rgba(244, 63, 94, 0.25)' : '1px solid rgba(16, 185, 129, 0.2)',
                        textAlign: 'center',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '17px',
                          fontWeight: 800,
                          color: stats.lowStock > 0 ? '#fb7185' : '#34d399',
                        }}
                      >
                        {stats.lowStock}
                      </div>
                      <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {isRtl ? 'نواقص' : 'Low Stock'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Admin Action Bar */}
                {isAdmin && (
                  <div
                    style={{
                      display: 'flex',
                      gap: '8px',
                      paddingTop: '12px',
                      borderTop: '1px solid rgba(148, 163, 184, 0.12)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => openEditBranch(branch)}
                      aria-label={isRtl ? `تعديل ${branch.name}` : `Edit ${branch.name}`}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: '1px solid rgba(56, 189, 248, 0.3)',
                        background: 'rgba(56, 189, 248, 0.12)',
                        color: '#7dd3fc',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <Pencil size={13} />
                      <span>{isRtl ? 'تعديل' : 'Edit'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={togglingId === branch.id}
                      onClick={() => handleToggleStatus(branch)}
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: '1px solid rgba(148, 163, 184, 0.2)',
                        background: 'rgba(255, 255, 255, 0.05)',
                        color: '#e2e8f0',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <Power size={13} />
                      {isActive
                        ? isRtl
                          ? 'تعطيل'
                          : 'Deactivate'
                        : isRtl
                          ? 'تفعيل'
                          : 'Activate'}
                    </button>

                    <button
                      type="button"
                      disabled={isOwnBranch}
                      title={
                        isOwnBranch
                          ? isRtl
                            ? 'لا يمكنك حذف فرعك الحالي'
                            : 'Cannot delete your own assigned branch'
                          : isRtl
                            ? 'حذف الفرع بالكامل'
                            : 'Delete branch & all users/data'
                      }
                      onClick={() => setDeleteTarget(branch)}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: isOwnBranch
                          ? '1px solid rgba(148, 163, 184, 0.12)'
                          : '1px solid rgba(244, 63, 94, 0.35)',
                        background: isOwnBranch
                          ? 'rgba(148, 163, 184, 0.06)'
                          : 'rgba(244, 63, 94, 0.14)',
                        color: isOwnBranch ? '#64748b' : '#fda4af',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: isOwnBranch ? 'not-allowed' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <Trash2 size={13} />
                      <span>{isRtl ? 'حذف' : 'Delete'}</span>
                    </button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </AsyncState>

      {/* Edit Branch Modal */}
      {editTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isRtl ? 'تعديل بيانات الفرع' : 'Edit Branch'}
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
                {isRtl ? 'تعديل بيانات الفرع' : 'Edit Branch'}
              </h3>
              <button
                type="button"
                aria-label={isRtl ? 'إغلاق' : 'Close'}
                onClick={() => !savingEdit && setEditTarget(null)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveEditBranch} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label htmlFor="edit-br-name" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {isRtl ? 'اسم الفرع *' : 'Branch Name *'}
                </label>
                <input id="edit-br-name" required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="field-input" />
              </div>
              <div>
                <label htmlFor="edit-br-code" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {isRtl ? 'كود الفرع *' : 'Branch Code *'}
                </label>
                <input id="edit-br-code" required value={editForm.code} onChange={(e) => setEditForm({ ...editForm, code: e.target.value })} className="field-input" />
              </div>
              <div>
                <label htmlFor="edit-br-addr" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {isRtl ? 'العنوان' : 'Address'}
                </label>
                <input id="edit-br-addr" value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} className="field-input" />
              </div>
              <div>
                <label htmlFor="edit-br-phone" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  {isRtl ? 'رقم الهاتف' : 'Phone'}
                </label>
                <input id="edit-br-phone" value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="field-input" />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <Button type="button" variant="secondary" disabled={savingEdit} onClick={() => setEditTarget(null)}>
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </Button>
                <Button type="submit" disabled={savingEdit}>
                  {savingEdit ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ التعديلات' : 'Save Changes')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Permanent Cascade Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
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
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '460px',
              borderRadius: '20px',
              background: 'linear-gradient(145deg, rgba(17, 25, 45, 0.96) 0%, rgba(10, 16, 30, 0.98) 100%)',
              border: '1px solid rgba(244, 63, 94, 0.35)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.75)',
              padding: '24px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '12px',
                    background: 'rgba(244, 63, 94, 0.16)',
                    border: '1px solid rgba(244, 63, 94, 0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#fb7185',
                  }}
                >
                  <AlertTriangle size={20} />
                </span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#f8fafc' }}>
                    {isRtl ? 'تأكيد حذف الفرع نهائياً' : 'Delete Branch Permanently'}
                  </h3>
                  <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                    {deleteTarget.name} ({deleteTarget.code})
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: '12px',
                background: 'rgba(244, 63, 94, 0.08)',
                border: '1px solid rgba(244, 63, 94, 0.2)',
                color: '#fecdd3',
                fontSize: '13px',
                lineHeight: 1.55,
                marginBottom: '18px',
              }}
            >
              {isRtl ? (
                <>
                  سيتم حذف هذا الفرع نهائياً من قاعدة البيانات مع <strong>كل البيانات المرتبطة به</strong>:
                  <ul style={{ margin: '8px 0 0', paddingInlineStart: '18px' }}>
                    <li>جميع الموظفين والمستخدمين التابعين للفرع ({deleteTarget.userCount} مستخدم)</li>
                    <li>المخزون، التشغيلات، المبيعات، التحويلات، المشتريات، والتنبيهات</li>
                  </ul>
                </>
              ) : (
                <>
                  This will permanently delete the branch from MySQL along with <strong>all associated records</strong>:
                  <ul style={{ margin: '8px 0 0', paddingInlineStart: '18px' }}>
                    <li>All assigned users & staff ({deleteTarget.userCount} users)</li>
                    <li>Inventory, batches, sales, transfers, purchases, and notifications</li>
                  </ul>
                </>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <Button variant="secondary" disabled={deleting} onClick={() => setDeleteTarget(null)}>
                {isRtl ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button
                variant="danger"
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                <Trash2 size={14} />
                {deleting
                  ? isRtl
                    ? 'جاري الحذف...'
                    : 'Deleting...'
                  : isRtl
                    ? 'تأكيد الحذف النهائي'
                    : 'Delete Permanently'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
