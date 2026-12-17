import { useEffect, useState } from 'react';
import { Eye, EyeOff, Plus, UserPlus } from 'lucide-react';
import {
  approveUser,
  createBranch,
  createUser,
  getBranches,
  getRoles,
  getUsers,
  rejectUser,
  updateUserBranch,
  updateUserRole,
  updateUserStatus,
} from '../services/pharmacyApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';
import TeamLanyardRail from '../components/TeamLanyardRail';

export default function Users() {
  const { t, tr, isRtl } = usePreferences();
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [branches, setBranches] = useState([]);
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [sortBy, setSortBy] = useState('branch_asc');
  const [tableHidden, setTableHidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [branchMode, setBranchMode] = useState('existing'); // 'existing' | 'new'
  const [activateImmediately, setActivateImmediately] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    roleId: '',
    branchId: '',
    newBranchName: '',
    newBranchCode: '',
    newBranchAddress: '',
    newBranchPhone: '',
  });

  const isAdmin = canManageAdmin(getUser());

  const loadAll = () =>
    Promise.all([getUsers(), getRoles(), getBranches()])
      .then(([uRes, rRes, bRes]) => {
        setUsers(uRes.items || []);
        setRoles(rRes.items || []);
        setBranches(bRes.items || []);
        if (rRes.items?.length) {
          const defaultRole = rRes.items.find((r) => r.role_name !== 'admin') || rRes.items[0];
          setForm((prev) => (prev.roleId ? prev : { ...prev, roleId: String(defaultRole.role_id) }));
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    Promise.all([getUsers(), getRoles(), getBranches()])
      .then(([uRes, rRes, bRes]) => {
        if (!active) return;
        setUsers(uRes.items || []);
        setRoles(rRes.items || []);
        setBranches(bRes.items || []);
        if (rRes.items?.length) {
          const defaultRole = rRes.items.find((r) => r.role_name !== 'admin') || rRes.items[0];
          setForm((prev) => (prev.roleId ? prev : { ...prev, roleId: String(defaultRole.role_id) }));
        }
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
  }, [isAdmin]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      let targetBranchId = form.branchId;
      if (branchMode === 'new') {
        const createdBranch = await createBranch({
          name: form.newBranchName.trim(),
          code: form.newBranchCode.trim().toUpperCase(),
          address: form.newBranchAddress.trim(),
          phone: form.newBranchPhone.trim(),
        });
        targetBranchId = String(createdBranch.branch_id);
      }

      const createdUser = await createUser({
        fullName: form.fullName,
        email: form.email,
        password: form.password,
        roleId: form.roleId,
        branchId: targetBranchId,
      });
      if (activateImmediately && createdUser?.user_id) {
        await approveUser(createdUser.user_id);
      }
      const defaultRole = roles.find((r) => r.role_name !== 'admin') || roles[0];
      setForm({
        fullName: '',
        email: '',
        password: '',
        roleId: defaultRole?.role_id ? String(defaultRole.role_id) : '',
        branchId: '',
        newBranchName: '',
        newBranchCode: '',
        newBranchAddress: '',
        newBranchPhone: '',
      });
      setBranchMode('existing');
      setShowForm(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div>
        <PageHeader title={t('users')} />
        <Card>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            Admin access required to manage users and role assignments.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={t('users')}
        action={
          <Button onClick={() => setShowForm((v) => !v)}>
            <UserPlus size={15} /> {showForm ? t('cancel') : t('createUser')}
          </Button>
        }
      />

      {showForm && (
        <Card style={{ marginBottom: '16px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
            <Button
              type="button"
              variant={branchMode === 'existing' ? 'primary' : 'secondary'}
              onClick={() => setBranchMode('existing')}
            >
              {t('existingBranchMode')}
            </Button>
            <Button
              type="button"
              variant={branchMode === 'new' ? 'primary' : 'secondary'}
              onClick={() => setBranchMode('new')}
            >
              {t('newBranchMode')}
            </Button>
          </div>

          <form onSubmit={handleCreate} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <div>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600 }}>{t('fullName')}</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                className="field-input"
              />
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600 }}>{t('email')}</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                className="field-input"
              />
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600 }}>{t('password')}</label>
              <input
                type="password"
                required
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="Min 8 chars, Aa1!"
                className="field-input"
              />
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600 }}>{t('role')}</label>
              <select
                value={form.roleId}
                onChange={(e) => setForm((f) => ({ ...f, roleId: e.target.value }))}
                className="field-input"
              >
                {roles
                  .filter((r) => r.role_name !== 'admin')
                  .map((r) => (
                    <option key={r.role_id} value={r.role_id}>
                      {r.role_name}
                    </option>
                  ))}
              </select>
            </div>

            {branchMode === 'existing' ? (
              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600 }}>{t('branch')}</label>
                <select
                  value={form.branchId}
                  onChange={(e) => setForm((f) => ({ ...f, branchId: e.target.value }))}
                  className="field-input"
                >
                  <option value="">{t('centralAllBranches')}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600 }}>{t('branchName')}</label>
                  <input
                    type="text"
                    required
                    value={form.newBranchName}
                    onChange={(e) => setForm((f) => ({ ...f, newBranchName: e.target.value }))}
                    placeholder="e.g. Heliopolis Branch"
                    className="field-input"
                  />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600 }}>{t('branchCode')}</label>
                  <input
                    type="text"
                    required
                    value={form.newBranchCode}
                    onChange={(e) => setForm((f) => ({ ...f, newBranchCode: e.target.value }))}
                    placeholder="e.g. BR-06"
                    className="field-input"
                  />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600 }}>{t('branchAddress')}</label>
                  <input
                    type="text"
                    value={form.newBranchAddress}
                    onChange={(e) => setForm((f) => ({ ...f, newBranchAddress: e.target.value }))}
                    className="field-input"
                  />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600 }}>{t('branchPhone')}</label>
                  <input
                    type="text"
                    value={form.newBranchPhone}
                    onChange={(e) => setForm((f) => ({ ...f, newBranchPhone: e.target.value }))}
                    className="field-input"
                  />
                </div>
              </>
            )}

            <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={activateImmediately}
                  onChange={(e) => setActivateImmediately(e.target.checked)}
                />
                <span>Activate user immediately (approve on create)</span>
              </label>
              <Button type="submit" disabled={saving}>
                <Plus size={15} /> {saving ? '...' : t('createUser')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <AsyncState loading={loading} error={error} empty={!loading && users.length === 0} emptyMessage="No users found.">
        <TeamLanyardRail
          users={users}
          branches={branches}
          roles={roles}
          isRtl={isRtl}
          onApprove={(userId) => approveUser(userId).then(loadAll).catch((err) => setError(err.message))}
          onReject={(userId) => rejectUser(userId).then(loadAll).catch((err) => setError(err.message))}
          onToggleStatus={(u) =>
            updateUserStatus(u.user_id, u.account_status === 'active' ? 'inactive' : 'active')
              .then(loadAll)
              .catch((err) => setError(err.message))
          }
          onRoleChange={(userId, roleId) => updateUserRole(userId, roleId).then(loadAll).catch((err) => setError(err.message))}
          onBranchChange={(userId, branchId) => updateUserBranch(userId, branchId).then(loadAll).catch((err) => setError(err.message))}
        />

        <Card style={{ marginTop: '18px', padding: '20px 22px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {tr('Users & Permissions Table', 'جدول المستخدمين والصلاحيات')} ({users.length})
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                {tr('Manage roles, branch assignments, approvals, and account status directly.', 'إدارة الأدوار، تعيين الفروع، الموافقات، وحالة الحسابات مباشرة.')}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {!tableHidden && (
                <>
                  <select
                    value={branchFilter}
                    onChange={(e) => setBranchFilter(e.target.value)}
                    className="field-input"
                    style={{ width: 'auto', minWidth: '175px' }}
                    aria-label={tr('Filter by Branch', 'تصفية حسب الفرع')}
                  >
                    <option value="all">
                      {tr('All Branches', 'كل الفروع')} ({users.length})
                    </option>
                    <option value="central">
                      {t('centralAllBranches')} ({users.filter((u) => !u.branch_id).length})
                    </option>
                    {branches.map((b) => {
                      const count = users.filter((u) => String(u.branch_id || '') === String(b.id)).length;
                      return (
                        <option key={b.id} value={String(b.id)}>
                          {b.name} ({count})
                        </option>
                      );
                    })}
                  </select>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="field-input"
                    style={{ width: 'auto', minWidth: '160px' }}
                    aria-label={tr('Sort Users', 'ترتيب المستخدمين')}
                  >
                    <option value="branch_asc">{tr('Sort: Branch (A → Z)', 'ترتيب: الفرع (أ ← ي)')}</option>
                    <option value="branch_desc">{tr('Sort: Branch (Z → A)', 'ترتيب: الفرع (ي ← أ)')}</option>
                    <option value="name_asc">{tr('Sort: Name (A → Z)', 'ترتيب: الاسم (أ ← ي)')}</option>
                    <option value="role_asc">{tr('Sort: Role (A → Z)', 'ترتيب: الدور (أ ← ي)')}</option>
                  </select>
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    aria-label={tr('Search users', 'بحث عن المستخدمين')}
                    placeholder={tr('Search name, email, role, branch...', 'بحث بالاسم، البريد، الدور، أو الفرع...')}
                    className="field-input"
                    style={{ width: '210px' }}
                  />
                </>
              )}
              <Button
                type="button"
                variant={tableHidden ? 'primary' : 'secondary'}
                onClick={() => setTableHidden((v) => !v)}
              >
                {tableHidden ? <Eye size={15} /> : <EyeOff size={15} />}
                {tableHidden ? tr('Show Details', 'إظهار الجدول') : tr('Hide & Blur', 'إخفاء وتمويه')}
              </Button>
            </div>
          </div>

          <div style={{ position: 'relative', borderRadius: '14px', overflow: 'hidden' }}>
            <div
              style={{
                overflowX: 'auto',
                filter: tableHidden ? 'blur(9px)' : 'none',
                opacity: tableHidden ? 0.32 : 1,
                pointerEvents: tableHidden ? 'none' : 'auto',
                userSelect: tableHidden ? 'none' : 'auto',
                transition: 'filter 0.25s ease, opacity 0.25s ease',
              }}
            >
              <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(148, 163, 184, 0.18)' }}>
                    <th style={{ textAlign: 'start', padding: '12px 14px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{tr('User', 'المستخدم')}</th>
                    <th style={{ textAlign: 'start', padding: '12px 14px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{tr('Email', 'البريد الإلكتروني')}</th>
                    <th style={{ textAlign: 'start', padding: '12px 14px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{tr('Role', 'الدور')}</th>
                    <th style={{ textAlign: 'start', padding: '12px 14px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{tr('Branch', 'الفرع')}</th>
                    <th style={{ textAlign: 'start', padding: '12px 14px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{tr('Status', 'الحالة')}</th>
                    <th style={{ textAlign: 'end', padding: '12px 14px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{tr('Actions', 'الإجراءات')}</th>
                  </tr>
                </thead>
                <tbody>
                  {users
                    .filter((u) => {
                      if (branchFilter === 'central' && u.branch_id) return false;
                      if (branchFilter !== 'all' && branchFilter !== 'central' && String(u.branch_id || '') !== branchFilter) {
                        return false;
                      }
                      const q = search.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        String(u.full_name || '').toLowerCase().includes(q) ||
                        String(u.email || '').toLowerCase().includes(q) ||
                        String(u.role_name || '').toLowerCase().includes(q) ||
                        String(u.branch_name || '').toLowerCase().includes(q)
                      );
                    })
                    .sort((a, b) => {
                      const branchA = String(a.branch_name || t('centralAllBranches'));
                      const branchB = String(b.branch_name || t('centralAllBranches'));
                      if (sortBy === 'branch_asc') {
                        return branchA.localeCompare(branchB) || String(a.full_name || '').localeCompare(String(b.full_name || ''));
                      }
                      if (sortBy === 'branch_desc') {
                        return branchB.localeCompare(branchA) || String(a.full_name || '').localeCompare(String(b.full_name || ''));
                      }
                      if (sortBy === 'role_asc') {
                        return String(a.role_name || '').localeCompare(String(b.role_name || '')) || branchA.localeCompare(branchB);
                      }
                      return String(a.full_name || '').localeCompare(String(b.full_name || ''));
                    })
                    .map((u) => {
                      const initials = String(u.full_name || 'U')
                        .split(' ')
                        .map((part) => part[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase();
                      return (
                        <tr
                          key={u.user_id}
                          style={{
                            borderBottom: '1px solid rgba(148, 163, 184, 0.1)',
                            transition: 'background-color 0.15s ease',
                          }}
                        >
                          <td style={{ padding: '12px 14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span
                                style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '999px',
                                  backgroundColor: 'rgba(56, 189, 248, 0.15)',
                                  border: '1px solid rgba(56, 189, 248, 0.35)',
                                  color: '#7dd3fc',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {initials}
                              </span>
                              <span style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '13.5px' }}>{u.full_name}</span>
                            </div>
                          </td>
                          <td style={{ padding: '12px 14px', color: 'var(--text-secondary)', fontSize: '13px' }}>{u.email}</td>
                          <td style={{ padding: '12px 14px' }}>
                            <select
                              value={u.role_id || ''}
                              onChange={(e) =>
                                updateUserRole(u.user_id, e.target.value)
                                  .then(loadAll)
                                  .catch((err) => setError(err.message))
                              }
                              className="field-input"
                              style={{ padding: '7px 11px', fontSize: '12.5px', minWidth: '140px' }}
                            >
                              {roles.map((r) => (
                                <option key={r.role_id} value={r.role_id}>
                                  {r.role_name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td style={{ padding: '12px 14px' }}>
                            <select
                              value={u.branch_id || ''}
                              onChange={(e) =>
                                updateUserBranch(u.user_id, e.target.value)
                                  .then(loadAll)
                                  .catch((err) => setError(err.message))
                              }
                              className="field-input"
                              style={{ padding: '7px 11px', fontSize: '12.5px', minWidth: '185px' }}
                            >
                              <option value="">{t('centralAllBranches')}</option>
                              {branches.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name} ({b.code})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td style={{ padding: '12px 14px' }}>
                            <StatusBadge status={u.account_status} />
                          </td>
                          <td style={{ padding: '12px 14px', textAlign: 'end' }}>
                            <div style={{ display: 'inline-flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                              {u.account_status === 'pending' ? (
                                <>
                                  <Button
                                    variant="success"
                                    style={{ padding: '6px 12px', fontSize: '12px' }}
                                    onClick={() => approveUser(u.user_id).then(loadAll).catch((err) => setError(err.message))}
                                  >
                                    {tr('Approve', 'موافقة')}
                                  </Button>
                                  <Button
                                    variant="danger"
                                    style={{ padding: '6px 12px', fontSize: '12px' }}
                                    onClick={() => rejectUser(u.user_id).then(loadAll).catch((err) => setError(err.message))}
                                  >
                                    {tr('Reject', 'رفض')}
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  variant={u.account_status === 'active' ? 'secondary' : 'success'}
                                  style={{ padding: '6px 12px', fontSize: '12px' }}
                                  onClick={() =>
                                    updateUserStatus(u.user_id, u.account_status === 'active' ? 'inactive' : 'active')
                                      .then(loadAll)
                                      .catch((err) => setError(err.message))
                                  }
                                >
                                  {u.account_status === 'active' ? tr('Deactivate', 'تعطيل') : tr('Activate', 'تفعيل')}
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {tableHidden && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(9, 14, 30, 0.28)',
                  backdropFilter: 'blur(4px)',
                }}
              >
                <Button
                  type="button"
                  onClick={() => setTableHidden(false)}
                  style={{
                    padding: '11px 22px',
                    fontSize: '13.5px',
                    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
                  }}
                >
                  <Eye size={16} /> {tr('Show Users & Permissions Table', 'إظهار جدول المستخدمين والصلاحيات')}
                </Button>
              </div>
            )}
          </div>
        </Card>
      </AsyncState>
    </div>
  );
}
