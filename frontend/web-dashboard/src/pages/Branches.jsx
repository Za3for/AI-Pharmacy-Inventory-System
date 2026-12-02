import { useEffect, useState } from 'react';
import { Building2, MapPin, Phone, Plus, Users } from 'lucide-react';
import { createBranch, getBranches } from '../services/pharmacyApi';
import { getNetworkInventory } from '../services/inventoryApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';

export default function Branches() {
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', address: '', phone: '' });

  const isAdmin = canManageAdmin(getUser());

  const loadBranches = () =>
    getBranches()
      .then(async (res) => {
        const list = res.items || [];
        const inv = await getNetworkInventory(list).catch(() => ({ items: [] }));
        const invItems = inv.items || [];
        const enriched = list.map((b) => {
          const rows = invItems.filter((i) => i.branchId === b.id);
          return {
            ...b,
            totalUnits: rows.length > 0 ? rows.reduce((s, r) => s + r.quantity, 0) : b.totalUnits ?? 0,
            medicineLines: rows.length > 0 ? rows.length : b.medicineLines ?? 0,
            lowStockCount: rows.length > 0
              ? rows.filter((r) => r.availableQuantity <= r.minThreshold).length
              : b.lowStockCount ?? 0,
          };
        });
        setBranches(enriched);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    loadBranches();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.code.trim()) return;
    setSaving(true);
    setError('');
    try {
      await createBranch(form);
      setForm({ name: '', code: '', address: '', phone: '' });
      setShowForm(false);
      await loadBranches();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Branches"
        action={
          isAdmin && (
            <Button onClick={() => setShowForm((v) => !v)}>
              <Plus size={16} /> {showForm ? 'Cancel' : 'Add Branch'}
            </Button>
          )
        }
      />

      {showForm && (
        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 700 }}>New Branch</h3>
          <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <input placeholder="Branch name *" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="pill-input" />
            <input placeholder="Branch code * (e.g. BR-04)" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="pill-input" />
            <input placeholder="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="pill-input" />
            <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="pill-input" />
            <div>
              <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Branch'}</Button>
            </div>
          </form>
        </Card>
      )}

      <AsyncState loading={loading} error={error} empty={!loading && branches.length === 0}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
          {branches.map((branch) => (
            <Card key={branch.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span className="sidebar-icon-bubble" style={{ width: '38px', height: '38px' }}>
                    <Building2 size={18} />
                  </span>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{branch.name}</h3>
                    <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{branch.code}</span>
                  </div>
                </div>
                <StatusBadge status={branch.status} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><MapPin size={14} /> {branch.address || 'No address'}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Phone size={14} /> {branch.phone || '-'}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Users size={14} /> {branch.userCount} assigned staff</span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '8px',
                  paddingTop: '12px',
                  borderTop: '1px solid var(--border-soft)',
                  textAlign: 'center',
                }}
              >
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 800 }}>{branch.totalUnits}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Units</div>
                </div>
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 800 }}>{branch.medicineLines}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Batches</div>
                </div>
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: branch.lowStockCount > 0 ? '#b91c1c' : '#15803d' }}>
                    {branch.lowStockCount}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Low Stock</div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </AsyncState>
    </div>
  );
}
