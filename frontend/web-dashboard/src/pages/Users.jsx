import { useEffect, useState } from 'react';
import { Plus, UserPlus } from 'lucide-react';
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
import { AsyncState, Button, Card, PageHeader } from '../components/ui';
import TeamLanyardRail from '../components/TeamLanyardRail';

export default function Users() {
  const { t, isRtl } = usePreferences();
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [branches, setBranches] = useState([]);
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
        if (!form.roleId && rRes.items?.length) {
          const defaultRole = rRes.items.find((r) => r.role_name !== 'admin') || rRes.items[0];
          setForm((prev) => ({ ...prev, roleId: String(defaultRole.role_id) }));
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    if (isAdmin) loadAll();
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      setForm({
        fullName: '',
        email: '',
        password: '',
        roleId: roles[0]?.role_id ? String(roles[0].role_id) : '',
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
      </AsyncState>
    </div>
  );
}
