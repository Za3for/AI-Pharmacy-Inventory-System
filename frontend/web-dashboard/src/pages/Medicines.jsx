import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { createMedicine, getCategories, getMedicines } from '../services/pharmacyApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';

const PAGE_LIMIT = 5;

export default function Medicines() {
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', genericName: '', categoryId: '', unit: 'Box', minThreshold: 15 });

  const isAdmin = canManageAdmin(getUser());

  useEffect(() => {
    getCategories().then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchCatalog = (targetPage = page, targetSearch = debouncedSearch, targetCat = categoryId) =>
    getMedicines({ page: targetPage, limit: PAGE_LIMIT, search: targetSearch, categoryId: targetCat })
      .then((res) => {
        setItems(res.items || []);
        setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    fetchCatalog(page, debouncedSearch, categoryId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedSearch, categoryId]);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    setError('');
    try {
      await createMedicine(form);
      setForm({ name: '', genericName: '', categoryId: '', unit: 'Box', minThreshold: 15 });
      setShowForm(false);
      setPage(1);
      await fetchCatalog(1, search, categoryId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Medicines"
        action={
          isAdmin && (
            <Button onClick={() => setShowForm((v) => !v)}>
              <Plus size={16} /> {showForm ? 'Cancel' : 'Add Medicine'}
            </Button>
          )
        }
      />

      {showForm && (
        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 700 }}>New Medicine</h3>
          <form onSubmit={handleAdd} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
            <input placeholder="Medicine name *" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="pill-input" />
            <input placeholder="Generic name" value={form.genericName} onChange={(e) => setForm({ ...form, genericName: e.target.value })} className="pill-input" />
            <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="pill-input">
              <option value="">Category</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
            <input placeholder="Unit (Box/Pen)" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="pill-input" />
            <input type="number" min="0" placeholder="Min stock" value={form.minThreshold} onChange={(e) => setForm({ ...form, minThreshold: e.target.value })} className="pill-input" />
            <div>
              <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Medicine'}</Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <div style={{ flex: '1 1 240px', maxWidth: '320px' }}>
            <label htmlFor="med-search" style={{ display: 'block', marginBottom: '6px', color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 600 }}>
              Search brand or generic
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
              placeholder="e.g. Paracetamol or Panadol"
              className="pill-input"
            />
          </div>

          <div style={{ flex: '0 1 220px' }}>
            <label htmlFor="med-cat" style={{ display: 'block', marginBottom: '6px', color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 600 }}>
              Category
            </label>
            <select
              id="med-cat"
              value={categoryId}
              onChange={(e) => {
                setLoading(true);
                setPage(1);
                setCategoryId(e.target.value);
              }}
              className="pill-input"
            >
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
          </div>
        </div>

        <AsyncState loading={loading} error={error} empty={!loading && items.length === 0} emptyMessage="No medicines match your filters.">
          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th>Generic</th>
                  <th>Category</th>
                  <th>Unit</th>
                  <th>Min Stock</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <tr key={m.id}>
                    <td style={{ fontWeight: 600 }}>
                      {m.name} {m.isControlled ? <StatusBadge status="rejected" label="Controlled" /> : null}
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>{m.genericName}</td>
                    <td>{m.category}</td>
                    <td>{m.unit}</td>
                    <td>{m.minThreshold}</td>
                    <td><StatusBadge status={m.isActive ? 'active' : 'inactive'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} medicines)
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
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={page >= pagination.totalPages}
                onClick={() => {
                  setLoading(true);
                  setPage((p) => p + 1);
                }}
              >
                Next
              </Button>
            </div>
          </div>
        </AsyncState>
      </Card>
    </div>
  );
}
