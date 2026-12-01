import { useEffect, useState } from 'react';
import { getInventory } from '../services/inventoryApi';

const LOW_STOCK_LIMIT = 10;
const EXPIRY_WARNING_DAYS = 30;

function daysUntil(dateString) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateString);
  return Math.ceil((target - today) / (1000 * 60 * 60 * 24));
}

export default function Inventory() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    getInventory()
      .then((data) => setItems(data.items || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const filtered = items.filter((i) =>
    i.medicineName.toLowerCase().includes(search.trim().toLowerCase())
  );

  const cardStyle = {
    backgroundColor: '#fff',
    padding: '20px',
    borderRadius: '12px',
    border: '1px solid #e2e8f0',
  };

  const cellStyle = {
    padding: '10px 12px',
    textAlign: 'left',
    borderBottom: '1px solid #e2e8f0',
  };

  const qtyStyle = (qty) =>
    qty < LOW_STOCK_LIMIT
      ? { ...cellStyle, color: '#dc2626', fontWeight: 700 }
      : cellStyle;

  const expiryStyle = (date) => {
    const days = daysUntil(date);
    if (days < 0) return { ...cellStyle, color: '#dc2626', fontWeight: 700 };
    if (days <= EXPIRY_WARNING_DAYS) return { ...cellStyle, color: '#d97706', fontWeight: 700 };
    return cellStyle;
  };

  const expiryLabel = (date) => {
    const days = daysUntil(date);
    if (days < 0) return `${date} (Expired)`;
    if (days <= EXPIRY_WARNING_DAYS) return `${date} (${days} days left)`;
    return date;
  };

  return (
    <div>
      <h2 style={{ marginBottom: '16px', color: '#f8fafc' }}>Medicines Inventory</h2>
      <div style={cardStyle}>
        <label htmlFor="search" style={{ display: 'block', marginBottom: '6px', color: '#475569' }}>
          Search by medicine name
        </label>
        <input
          id="search"
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="e.g. Panadol"
          style={{
            width: '100%',
            maxWidth: '320px',
            padding: '8px 12px',
            marginBottom: '16px',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            color: '#0f172a',
            backgroundColor: '#fff',
          }}
        />

        {loading && <p style={{ color: '#64748b', margin: 0 }}>Loading inventory...</p>}

        {!loading && error && (
          <p role="alert" style={{ color: '#dc2626', margin: 0 }}>{error}</p>
        )}

        {!loading && !error && items.length === 0 && (
          <p style={{ color: '#64748b', margin: 0 }}>No inventory records found.</p>
        )}

        {!loading && !error && items.length > 0 && filtered.length === 0 && (
          <p style={{ color: '#64748b', margin: 0 }}>No medicines match your search.</p>
        )}

        {!loading && !error && filtered.length > 0 && (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={cellStyle}>Medicine</th>
                <th style={cellStyle}>Batch</th>
                <th style={cellStyle}>Expiry</th>
                <th style={cellStyle}>Qty</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <tr key={`${i.medicineId}-${i.batchNumber}`}>
                  <td style={cellStyle}>{i.medicineName}</td>
                  <td style={cellStyle}>{i.batchNumber}</td>
                  <td style={expiryStyle(i.expiryDate)}>{expiryLabel(i.expiryDate)}</td>
                  <td style={qtyStyle(i.quantity)}>{i.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}