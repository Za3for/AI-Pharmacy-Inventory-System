import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Building2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  Search,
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
import { AsyncState, Button, Card, ModalPortal, PageHeader, StatusBadge } from '../components/ui';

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
  const [editForm, setEditForm] = useState({
    name: '',
    code: '',
    address: '',
    phone: '',
    tax_registration_no: '',
    gln_code: '',
    eta_pos_serial: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState(null);

  const [form, setForm] = useState({
    name: '',
    code: '',
    city: 'Cairo',
    address: '',
    managerName: '',
    phone: '',
    tax_registration_no: '',
    gln_code: '',
    eta_pos_serial: '',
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
    let maxBranchUnits = 1;
    for (const b of branches) {
      if (b.status === 'active') activeCount += 1;
      totalStaff += Number(b.userCount || 0);
      const s = branchStats.get(String(b.id));
      if (s) {
        totalUnits += s.totalUnits;
        totalLowStock += s.lowStock;
        if (s.totalUnits > maxBranchUnits) maxBranchUnits = s.totalUnits;
      }
    }
    const avgHealthPct =
      branches.length > 0
        ? Math.max(0, Math.min(100, Math.round(((activeCount / branches.length) * 100) - Math.min(25, totalLowStock * 1.5))))
        : 100;
    return { activeCount, totalStaff, totalUnits, totalLowStock, maxBranchUnits, avgHealthPct };
  }, [branches, branchStats]);

  const filteredBranches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return branches.filter((b) => {
      if (selectedBranchId && Number(b.id) !== Number(selectedBranchId)) return false;
      if (!q) return true;
      return (
        String(b.name || '').toLowerCase().includes(q) ||
        String(b.code || '').toLowerCase().includes(q) ||
        String(b.city || '').toLowerCase().includes(q)
      );
    });
  }, [branches, search, selectedBranchId]);

  const alertBranches = useMemo(
    () =>
      branches.filter((b) => {
        const s = branchStats.get(String(b.id));
        return b.status !== 'active' || (s && s.lowStock > 0);
      }),
    [branches, branchStats],
  );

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
        tax_registration_no: '',
        gln_code: '',
        eta_pos_serial: '',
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
      tax_registration_no: branch.tax_registration_no || '',
      gln_code: branch.gln_code || '',
      eta_pos_serial: branch.eta_pos_serial || '',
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
        title={isRtl ? 'الفروع والمواقع' : 'Branches & Locations'}
        subtitle={
          !loading && branches.length > 0
            ? isRtl
              ? `${networkTotals.activeCount} فروع نشطة · ${networkTotals.totalUnits.toLocaleString()} وحدة متاحة · صحة المخزون ${networkTotals.avgHealthPct}%`
              : `${networkTotals.activeCount} Active locations · ${networkTotals.totalUnits.toLocaleString()} units monitored · Avg Health ${networkTotals.avgHealthPct}%`
            : undefined
        }
        action={
          isAdmin && (
            <Button onClick={() => setShowForm((v) => !v)}>
              <Plus size={16} /> {showForm ? (isRtl ? 'إلغاء' : 'Cancel') : (isRtl ? 'إضافة فرع' : 'Add Branch')}
            </Button>
          )
        }
      />

      {/* Top Branch Location Tiles Row */}
      {!loading && branches.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
            gap: '12px',
            marginBottom: '18px',
          }}
        >
          {branches.map((branch, idx) => {
            const stats = branchStats.get(String(branch.id)) || { totalUnits: 0, batches: 0, lowStock: 0 };
            const isActive = branch.status === 'active';
            const isSelected = Number(selectedBranchId) === Number(branch.id);
            const dotColor = !isActive ? '#71717a' : stats.lowStock > 0 ? '#f59e0b' : '#22c55e';
            const statusText = !isActive
              ? isRtl
                ? 'غير نشط'
                : 'Inactive'
              : stats.lowStock > 0
                ? isRtl
                  ? `${stats.lowStock} نواقص`
                  : `Low Stock · ${stats.lowStock}`
                : isRtl
                  ? 'ممتاز'
                  : 'Optimal';

            return (
              <button
                key={branch.id}
                type="button"
                onClick={() => setSelectedBranchId((prev) => (Number(prev) === Number(branch.id) ? null : branch.id))}
                style={{
                  textAlign: 'center',
                  padding: '6px 4px',
                  borderRadius: '14px',
                  backgroundColor: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <div
                  style={{
                    position: 'relative',
                    width: '64px',
                    height: '64px',
                    borderRadius: '16px',
                    backgroundColor: isSelected ? 'var(--bg-muted)' : 'var(--bg-surface)',
                    border: isSelected ? '1.5px solid #f4f4f5' : '1px solid var(--border-soft)',
                    boxShadow: isSelected ? '0 0 0 3px rgba(255, 255, 255, 0.08)' : 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isSelected ? '#ffffff' : 'var(--text-secondary)',
                    transition: 'border-color 0.15s ease, background-color 0.15s ease',
                  }}
                >
                  {idx === 0 ? <Building2 size={22} /> : <MapPin size={22} />}
                  <span
                    style={{
                      position: 'absolute',
                      top: '8px',
                      insetInlineEnd: '8px',
                      width: '7px',
                      height: '7px',
                      borderRadius: '999px',
                      backgroundColor: dotColor,
                    }}
                  />
                </div>
                <div style={{ minWidth: 0, width: '100%' }}>
                  <div
                    style={{
                      fontSize: '12.5px',
                      fontWeight: 700,
                      color: 'var(--text-primary)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {branch.name}
                  </div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                    {stats.totalUnits.toLocaleString()} {isRtl ? 'وحدة' : 'units'}
                  </div>
                  <div style={{ fontSize: '11px', color: dotColor, fontWeight: 600, marginTop: '1px' }}>
                    {statusText}
                  </div>
                </div>
              </button>
            );
          })}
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
            {isAdmin && (
              <>
                <input
                  placeholder={isRtl ? 'السجل الضريبي (tax_registration_no)' : 'Tax Registration No (ETA)'}
                  value={form.tax_registration_no}
                  onChange={(e) => setForm({ ...form, tax_registration_no: e.target.value })}
                  className="field-input"
                />
                <input
                  placeholder={isRtl ? 'كود الموقع العالمي (GLN)' : 'GS1 GLN Code'}
                  value={form.gln_code}
                  onChange={(e) => setForm({ ...form, gln_code: e.target.value })}
                  className="field-input"
                />
                <input
                  placeholder={isRtl ? 'سيريال جهاز الـ POS الضريبي' : 'ETA POS Serial'}
                  value={form.eta_pos_serial}
                  onChange={(e) => setForm({ ...form, eta_pos_serial: e.target.value })}
                  className="field-input"
                />
              </>
            )}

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
        <div className="branches-ops-grid">
          {/* Left Column: Distribution + Network Balance + Branch Directory */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '14px' }}>
              <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '14.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {isRtl ? 'توزيع المخزون عبر الفروع' : 'Branch Stock & Capacity Distribution'}
                    </h3>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {isRtl ? 'المخزون الحالي مقارنة بأعلى فرع في الشبكة' : 'Current stock volume across active locations'}
                    </div>
                  </div>
                  {selectedBranchId && (
                    <Button variant="secondary" style={{ padding: '4px 9px', fontSize: '11.5px' }} onClick={() => setSelectedBranchId(null)}>
                      {isRtl ? 'عرض الكل' : 'Show All'}
                    </Button>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {branches.map((branch) => {
                    const stats = branchStats.get(String(branch.id)) || { totalUnits: 0, batches: 0, lowStock: 0 };
                    const pct = Math.max(stats.totalUnits > 0 ? 6 : 0, Math.round((stats.totalUnits / networkTotals.maxBranchUnits) * 100));
                    return (
                      <div key={branch.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 120px) 1fr auto', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {branch.name}
                        </span>
                        <div style={{ height: '7px', borderRadius: '999px', backgroundColor: 'var(--bg-soft)', overflow: 'hidden' }}>
                          <div
                            style={{
                              width: `${pct}%`,
                              height: '100%',
                              borderRadius: '999px',
                              backgroundColor: branch.status === 'active' ? '#3b5bff' : '#52525b',
                              transition: 'width 0.35s ease',
                            }}
                          />
                        </div>
                        <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', minWidth: '58px', textAlign: 'end' }}>
                          {stats.totalUnits.toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Card>

              {/* Branch Stock Balance Network Map */}
              <Card>
                <div style={{ marginBottom: '8px' }}>
                  <h3 style={{ margin: 0, fontSize: '14.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {isRtl ? 'حالة توازن المخزون بين الفروع' : 'Branch Stock Balance Status'}
                  </h3>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {isRtl ? 'الفائض والنواقص عبر شبكة الفروع' : 'Surplus vs Deficit stock levels across locations'}
                  </div>
                </div>

                {(() => {
                  const hub = branches[0];
                  const spokes = branches.slice(1, 7);
                  const coords = [
                    { x: 245, y: 42 },
                    { x: 268, y: 98 },
                    { x: 235, y: 150 },
                    { x: 145, y: 155 },
                    { x: 55, y: 132 },
                    { x: 48, y: 60 },
                  ];
                  const cx = 148;
                  const cy = 86;
                  return (
                    <svg viewBox="0 0 300 175" style={{ width: '100%', height: 'auto', display: 'block' }}>
                      {spokes.map((b, i) => {
                        const pos = coords[i % coords.length];
                        const s = branchStats.get(String(b.id)) || { lowStock: 0 };
                        const lineColor = b.status !== 'active' ? '#52525b' : s.lowStock > 0 ? '#f59e0b' : '#3b5bff';
                        return (
                          <g key={b.id}>
                            <path
                              d={`M ${cx} ${cy} Q ${(cx + pos.x) / 2} ${Math.min(cy, pos.y) - 14} ${pos.x} ${pos.y}`}
                              fill="none"
                              stroke={lineColor}
                              strokeOpacity="0.45"
                              strokeWidth="1.5"
                              strokeDasharray="4 4"
                            />
                            <circle cx={pos.x} cy={pos.y} r="4.5" fill={lineColor} />
                            <text x={pos.x} y={pos.y - 8} textAnchor="middle" fill="var(--text-primary)" fontSize="9.5" fontWeight="600">
                              {b.name.length > 14 ? `${b.name.slice(0, 12)}…` : b.name}
                            </text>
                            <text
                              x={pos.x}
                              y={pos.y + 13}
                              textAnchor="middle"
                              fill={s.lowStock > 0 ? '#fb7185' : '#34d399'}
                              fontSize="8.5"
                              fontWeight="600"
                            >
                              {b.status !== 'active' ? 'Inactive' : s.lowStock > 0 ? `-${s.lowStock} Low` : 'Optimal'}
                            </text>
                          </g>
                        );
                      })}
                      {hub && (
                        <g>
                          <circle cx={cx} cy={cy} r="14" fill="var(--bg-soft)" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
                          <circle cx={cx} cy={cy} r="4.5" fill="#22c55e" />
                          <text x={cx} y={cy - 20} textAnchor="middle" fill="var(--text-primary)" fontSize="10" fontWeight="700">
                            {hub.name.length > 16 ? `${hub.name.slice(0, 14)}…` : hub.name}
                          </text>
                        </g>
                      )}
                    </svg>
                  );
                })()}
              </Card>
            </div>

            {/* Branch Performance & Inventory Directory Table */}
            <Card style={{ padding: '18px 20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {isRtl ? 'دليل وأداء الفروع' : 'Branch Performance & Inventory Directory'}
                </h3>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative', minWidth: '190px' }}>
                    <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', top: '50%', insetInlineStart: '10px', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                    <input
                      className="pill-input"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={isRtl ? 'بحث...' : 'Search...'}
                      style={{ padding: '6px 10px', paddingInlineStart: '30px', fontSize: '12.5px' }}
                    />
                  </div>
                  {isAdmin && (
                    <Button onClick={() => setShowForm((v) => !v)} style={{ padding: '6px 14px', fontSize: '12.5px', borderRadius: '999px' }}>
                      <Plus size={14} /> {showForm ? (isRtl ? 'إلغاء' : 'Cancel') : (isRtl ? 'إضافة فرع' : 'Add Branch')}
                    </Button>
                  )}
                </div>
              </div>

              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>{isRtl ? 'الفرع' : 'Branch'}</th>
                      <th>{isRtl ? 'المدير' : 'Manager'}</th>
                      <th>{isRtl ? 'المخزون' : 'Inventory'}</th>
                      <th>{isRtl ? 'الحالة' : 'Status'}</th>
                      {isAdmin && <th style={{ textAlign: 'end' }}>{isRtl ? 'إجراءات' : 'Actions'}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBranches.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 5 : 4} style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>
                          {isRtl ? 'لا توجد فروع مطابقة للبحث.' : 'No branches match your search.'}
                        </td>
                      </tr>
                    ) : (
                      filteredBranches.map((branch) => {
                        const stats = branchStats.get(String(branch.id)) || { totalUnits: 0, batches: 0, lowStock: 0 };
                        const isActive = branch.status === 'active';
                        const isOwnBranch = currentUser?.branchId && Number(currentUser.branchId) === Number(branch.id);
                        const healthStatus = !isActive
                          ? 'inactive'
                          : stats.lowStock > 0
                            ? 'warning'
                            : 'active';
                        const healthLabel = !isActive
                          ? isRtl ? 'متوقف' : 'Inactive'
                          : stats.lowStock > 0
                            ? isRtl ? `نواقص (${stats.lowStock})` : `Low Stock (${stats.lowStock})`
                            : isRtl ? 'ممتاز' : 'Optimal';

                        return (
                          <tr key={branch.id}>
                            <td>
                              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{branch.name}</div>
                              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '1px' }}>
                                {branch.code} · {branch.userCount} {isRtl ? 'موظف' : 'staff'}
                              </div>
                            </td>
                            <td style={{ color: 'var(--text-secondary)' }}>
                              <div>{branch.managerName || '—'}</div>
                              {branch.phone && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }} dir="ltr">{branch.phone}</div>}
                            </td>
                            <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                                {stats.totalUnits.toLocaleString()} {isRtl ? 'وحدة' : 'units'}
                              </div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                {stats.batches} {isRtl ? 'دفعة' : 'batches'}
                              </div>
                            </td>
                            <td>
                              <StatusBadge status={healthStatus} label={healthLabel} />
                            </td>
                            {isAdmin && (
                              <td style={{ textAlign: 'end', whiteSpace: 'nowrap' }}>
                                <div style={{ display: 'inline-flex', gap: '6px' }}>
                                  <button
                                    type="button"
                                    onClick={() => openEditBranch(branch)}
                                    aria-label={isRtl ? `تعديل ${branch.name}` : `Edit ${branch.name}`}
                                    className="btn-pill btn-pill-soft"
                                    style={{ padding: '4px 10px', fontSize: '11.5px', color: '#7dd3fc' }}
                                  >
                                    <Pencil size={12} />
                                    {isRtl ? 'تعديل' : 'Edit'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={togglingId === branch.id}
                                    onClick={() => handleToggleStatus(branch)}
                                    className="btn-pill btn-pill-soft"
                                    style={{ padding: '4px 10px', fontSize: '11.5px' }}
                                  >
                                    <Power size={12} />
                                    {isActive ? (isRtl ? 'تعطيل' : 'Disable') : (isRtl ? 'تفعيل' : 'Enable')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isOwnBranch}
                                    title={isOwnBranch ? (isRtl ? 'لا يمكنك حذف فرعك الحالي' : 'Cannot delete your own assigned branch') : (isRtl ? 'حذف الفرع' : 'Delete branch')}
                                    onClick={() => setDeleteTarget(branch)}
                                    className="btn-pill"
                                    style={{
                                      padding: '4px 9px',
                                      fontSize: '11.5px',
                                      backgroundColor: isOwnBranch ? 'transparent' : 'rgba(244, 63, 94, 0.12)',
                                      borderColor: isOwnBranch ? 'var(--border-soft)' : 'rgba(244, 63, 94, 0.28)',
                                      color: isOwnBranch ? 'var(--text-muted)' : '#fb7185',
                                      cursor: isOwnBranch ? 'not-allowed' : 'pointer',
                                    }}
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          {/* Right Column: Integrated Capacity & Branch Alerts Panel */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {isRtl ? 'كفاءة التشغيل والسعة' : 'Capacity Utilization'}
                </h3>
                <span style={{ fontSize: '11.5px', fontWeight: 600, padding: '3px 8px', borderRadius: '6px', backgroundColor: 'var(--bg-soft)', border: '1px solid var(--border-soft)', color: 'var(--text-secondary)' }}>
                  {branches.length} {isRtl ? 'فروع' : 'Locations'}
                </span>
              </div>

              {/* Semi-circular Cobalt Gauge */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '6px 0 12px' }}>
                <svg viewBox="0 0 180 100" style={{ width: '170px', height: '94px', overflow: 'visible' }}>
                  <path
                    d="M 20 88 A 70 70 0 0 1 160 88"
                    fill="none"
                    stroke="var(--bg-soft)"
                    strokeWidth="14"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 20 88 A 70 70 0 0 1 160 88"
                    fill="none"
                    stroke="#3b5bff"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray={`${Math.round((networkTotals.avgHealthPct / 100) * 220)} 220`}
                  />
                </svg>
                <div style={{ marginTop: '-34px', textAlign: 'center' }}>
                  <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                    {networkTotals.avgHealthPct}%
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {networkTotals.totalUnits.toLocaleString()} {isRtl ? 'وحدة بالشبكة' : 'total units'}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px', marginBottom: '14px' }}>
                {branches.slice(0, 5).map((branch) => {
                  const stats = branchStats.get(String(branch.id)) || { totalUnits: 0, lowStock: 0 };
                  const dotColor = branch.status !== 'active' ? '#71717a' : stats.lowStock > 0 ? '#f59e0b' : '#22c55e';
                  const sharePct = networkTotals.totalUnits > 0 ? Math.round((stats.totalUnits / networkTotals.totalUnits) * 100) : 0;
                  return (
                    <div key={branch.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12.5px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary)', minWidth: 0 }}>
                        <span style={{ width: '7px', height: '7px', borderRadius: '999px', backgroundColor: dotColor, flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{branch.name}</span>
                      </span>
                      <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                        {sharePct}% {isRtl ? 'حصة' : 'share'}
                      </span>
                    </div>
                  );
                })}
              </div>

              <Link
                to="/operations"
                className="btn-pill btn-pill-dark"
                style={{ width: '100%', justifyContent: 'center', borderRadius: '999px' }}
              >
                {isRtl ? 'إدارة التحويلات بين الفروع' : 'Optimize Transfers'} <ArrowRight size={14} />
              </Link>
            </Card>

            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {isRtl ? 'تنبيهات وحالة الفروع' : 'Branch Alerts & Status'}
                </h3>
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 600,
                    padding: '3px 8px',
                    borderRadius: '6px',
                    backgroundColor: alertBranches.length > 0 ? 'rgba(244, 63, 94, 0.14)' : 'rgba(16, 185, 129, 0.12)',
                    border: alertBranches.length > 0 ? '1px solid rgba(244, 63, 94, 0.28)' : '1px solid rgba(16, 185, 129, 0.28)',
                    color: alertBranches.length > 0 ? '#fb7185' : '#34d399',
                  }}
                >
                  {alertBranches.length} {isRtl ? 'تنبيه' : 'attention'}
                </span>
              </div>

              {alertBranches.length === 0 ? (
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', padding: '12px', borderRadius: '8px', backgroundColor: 'var(--bg-soft)', border: '1px solid var(--border-soft)' }}>
                  {isRtl ? 'جميع الفروع تعمل بكفاءة ولا توجد نواقص حرجة.' : 'All branches are active with zero low-stock alerts.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {alertBranches.slice(0, 4).map((branch) => {
                    const stats = branchStats.get(String(branch.id)) || { lowStock: 0 };
                    return (
                      <div
                        key={branch.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          backgroundColor: 'var(--bg-soft)',
                          border: '1px solid var(--border-soft)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <span
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '8px',
                              backgroundColor: 'rgba(244, 63, 94, 0.12)',
                              color: '#fb7185',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <AlertTriangle size={14} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {branch.name}
                            </div>
                            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                              {branch.status !== 'active'
                                ? isRtl ? 'الفرع متوقف حالياً' : 'Branch inactive'
                                : isRtl ? `${stats.lowStock} أصناف ناقصة` : `${stats.lowStock} low-stock SKUs`}
                            </div>
                          </div>
                        </div>
                        <Link
                          to={`/recommendations?branchId=${branch.id}&branchName=${encodeURIComponent(branch.name)}`}
                          className="btn-pill btn-pill-soft"
                          style={{ padding: '5px 10px', fontSize: '11.5px', flexShrink: 0 }}
                        >
                          {isRtl ? 'موازنة' : 'Rebalance'}
                        </Link>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </div>
      </AsyncState>

      {/* Edit Branch Modal */}
      {editTarget && (
        <ModalPortal>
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
              {isAdmin && (
                <div style={{ borderTop: '1px solid rgba(148,163,184,0.2)', paddingTop: '10px', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#38bdf8' }}>
                    {isRtl ? 'إعدادات الكيان الضريبي (للأدمن فقط — ETA / GS1)' : 'Tax Entity Settings (Admin Only — ETA / GS1)'}
                  </div>
                  <div>
                    <label htmlFor="edit-br-tax" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                      {isRtl ? 'رقم التسجيل الضريبي (tax_registration_no)' : 'Tax Registration No'}
                    </label>
                    <input
                      id="edit-br-tax"
                      value={editForm.tax_registration_no}
                      onChange={(e) => setEditForm({ ...editForm, tax_registration_no: e.target.value })}
                      placeholder="e.g. 100-200-300"
                      className="field-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-br-gln" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                      {isRtl ? 'كود الموقع (gln_code)' : 'GLN Code'}
                    </label>
                    <input
                      id="edit-br-gln"
                      value={editForm.gln_code}
                      onChange={(e) => setEditForm({ ...editForm, gln_code: e.target.value })}
                      placeholder="e.g. 6220000000001"
                      className="field-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-br-eta-serial" style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
                      {isRtl ? 'سيريال الـ POS للضرائب (eta_pos_serial)' : 'ETA POS Serial'}
                    </label>
                    <input
                      id="edit-br-eta-serial"
                      value={editForm.eta_pos_serial}
                      onChange={(e) => setEditForm({ ...editForm, eta_pos_serial: e.target.value })}
                      placeholder="e.g. POS-CAI-001"
                      className="field-input"
                    />
                  </div>
                </div>
              )}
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
        </ModalPortal>
      )}

      {/* Permanent Cascade Delete Confirmation Modal */}
      {deleteTarget && (
        <ModalPortal>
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
              borderRadius: '14px',
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(244, 63, 94, 0.35)',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.7)',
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
                    <li>المخزون، الدفعات، المبيعات، التحويلات، المشتريات، والتنبيهات</li>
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
        </ModalPortal>
      )}
    </div>
  );
}
