import { useEffect, useState } from 'react';
import { Building2, MapPin, Phone, Plus, User } from 'lucide-react';
import { createBranch, getBranches } from '../services/pharmacyApi';
import { canManageAdmin, getUser } from '../services/authStore';
import {
  AsyncState,
  Button,
  Card,
  PageHeader,
  StatusBadge,
} from '../components/ui';
import { fieldInputStyle } from '../components/uiStyles';

export default function Branches() {
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', city: 'Cairo', address: '', managerName: '', phone: '' });

  const isAdmin = canManageAdmin(getUser());

  const loadBranches = () =>
    getBranches()
      .then((res) => setBranches(res.items || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    loadBranches();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      await createBranch(form);
      setForm({ name: '', code: '', city: 'Cairo', address: '', managerName: '', phone: '' });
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
        title="Pharmacy Branches"
        subtitle="Connected branches, managers, and stock health across the network"
        action={
          isAdmin && (
            <Button onClick={() => setShowForm((v) => !v)}>
              <Plus size={16} /> {showForm ? 'Cancel' : 'Add Branch'}
            </Button>
          )
        }
      />

      {showForm && (
        <Card style={{ marginBottom: '20px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '16px', color: '#0f172a' }}>New Branch</h3>
          <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <input
              placeholder="Branch name *"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              style={fieldInputStyle}
            />
            <input
              placeholder="Code (e.g. BR-04)"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              style={fieldInputStyle}
            />
            <input
              placeholder="City"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              style={fieldInputStyle}
            />
            <input
              placeholder="Address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              style={fieldInputStyle}
            />
            <input
              placeholder="Manager name"
              value={form.managerName}
              onChange={(e) => setForm({ ...form, managerName: e.target.value })}
              style={fieldInputStyle}
            />
            <input
              placeholder="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              style={fieldInputStyle}
            />
            <div>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : 'Save Branch'}
              </Button>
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
                  <Building2 size={22} color="#0ea5e9" />
                  <div>
                    <h3 style={{ margin: 0, fontSize: '17px', color: '#0f172a' }}>{branch.name}</h3>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>{branch.code} • {branch.city}</span>
                  </div>
                </div>
                <StatusBadge status={branch.status} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', color: '#475569', marginBottom: '14px' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <MapPin size={14} /> {branch.address || 'No address'}
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <User size={14} /> Manager: {branch.managerName}
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Phone size={14} /> {branch.phone || '-'}
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '8px',
                  paddingTop: '12px',
                  borderTop: '1px solid #e2e8f0',
                  textAlign: 'center',
                }}
              >
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>{branch.totalUnits}</div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>Total Units</div>
                </div>
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>{branch.medicineLines}</div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>Batches</div>
                </div>
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: branch.lowStockCount > 0 ? '#dc2626' : '#16a34a' }}>
                    {branch.lowStockCount}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>Low Stock</div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </AsyncState>
    </div>
  );
}
