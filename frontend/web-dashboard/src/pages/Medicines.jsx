import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { createMedicine, getMedicines } from '../services/pharmacyApi';
import { canManageAdmin, getUser } from '../services/authStore';
import {
  AsyncState,
  Button,
  Card,
  PageHeader,
} from '../components/ui';
import {
  fieldInputStyle,
  tableCellStyle,
  tableHeaderStyle,
} from '../components/uiStyles';

const PAGE_LIMIT = 5;

export default function Medicines() {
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
  const [form, setForm] = useState({ name: '', genericName: '', category: 'Analgesics', unit: 'Box', minThreshold: 15, unitPrice: 50 });

  const isAdmin = canManageAdmin(getUser());

  const fetchCatalog = (targetPage = page, targetSearch = search, targetCategory = category) =>
    getMedicines({ page: targetPage, limit: PAGE_LIMIT, search: targetSearch, category: targetCategory })
      .then((res) => {
        setItems(res.items || []);
        setCategories(res.categories || []);
        setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    fetchCatalog(page, search, category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search, category]);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      await createMedicine(form);
      setForm({ name: '', genericName: '', category: 'Analgesics', unit: 'Box', minThreshold: 15, unitPrice: 50 });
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
        title="Medicines Catalog"
        subtitle="Master drug catalog, safety thresholds, and network stock totals"
        action={
          isAdmin && (
            <Button onClick={() => setShowForm((v) => !v)}>
              <Plus size={16} /> {showForm ? 'Cancel' : 'Add Medicine'}
            </Button>
          )
        }
      />

      {showForm && (
        <Card style={{ marginBottom: '20px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '16px', color: '#0f172a' }}>New Medicine</h3>
          <form onSubmit={handleAdd} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
            <input placeholder="Brand name *" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={fieldInputStyle} />
            <input placeholder="Generic name" value={form.genericName} onChange={(e) => setForm({ ...form, genericName: e.target.value })} style={fieldInputStyle} />
            <input placeholder="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} style={fieldInputStyle} />
            <input placeholder="Unit (Box/Pen)" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} style={fieldInputStyle} />
            <input type="number" min="1" placeholder="Min threshold" value={form.minThreshold} onChange={(e) => setForm({ ...form, minThreshold: e.target.value })} style={fieldInputStyle} />
            <input type="number" min="1" placeholder="Unit price (EGP)" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} style={fieldInputStyle} />
            <div>
              <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Medicine'}</Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <div style={{ flex: '1 1 240px', maxWidth: '320px' }}>
            <label htmlFor="med-search" style={{ display: 'block', marginBottom: '6px', color: '#475569', fontSize: '13px', fontWeight: 600 }}>
              Search brand or generic name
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
              style={fieldInputStyle}
            />
          </div>

          <div style={{ flex: '0 1 220px' }}>
            <label htmlFor="med-cat" style={{ display: 'block', marginBottom: '6px', color: '#475569', fontSize: '13px', fontWeight: 600 }}>
              Category
            </label>
            <select
              id="med-cat"
              value={category}
              onChange={(e) => {
                setLoading(true);
                setPage(1);
                setCategory(e.target.value);
              }}
              style={fieldInputStyle}
            >
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
        </div>

        <AsyncState loading={loading} error={error} empty={!loading && items.length === 0} emptyMessage="No medicines match your filters.">
          <div className="table-scroll">
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={tableHeaderStyle}>Medicine</th>
                  <th style={tableHeaderStyle}>Generic</th>
                  <th style={tableHeaderStyle}>Category</th>
                  <th style={tableHeaderStyle}>Unit Price</th>
                  <th style={tableHeaderStyle}>Min Threshold</th>
                  <th style={tableHeaderStyle}>Network Stock</th>
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <tr key={m.id}>
                    <td style={{ ...tableCellStyle, fontWeight: 600 }}>{m.name}</td>
                    <td style={{ ...tableCellStyle, color: '#475569' }}>{m.genericName}</td>
                    <td style={tableCellStyle}>{m.category}</td>
                    <td style={tableCellStyle}>EGP {m.unitPrice}</td>
                    <td style={tableCellStyle}>{m.minThreshold} {m.unit}</td>
                    <td style={tableCellStyle}>{m.totalStock} ({m.branchCount} branches)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '13px', color: '#64748b' }}>
              Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} medicines)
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
