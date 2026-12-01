import { useEffect, useState } from 'react';
import { getInventory } from '../services/inventoryApi';

export default function Inventory() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getInventory()
      .then((data) => setItems(data.items || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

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

  return (
    <div>
      <h2 style={{ marginBottom: '16px', color: '#0f172a' }}>Medicines Inventory</h2>
      <div style={cardStyle}>
        {loading && <p style={{ color: '#64748b', margin: 0 }}>Loading inventory...</p>}

        {!loading && error && (
          <p role="alert" style={{ color: '#dc2626', margin: 0 }}>{error}</p>
        )}

        {!loading && !error && items.length === 0 && (
          <p style={{ color: '#64748b', margin: 0 }}>No inventory records found.</p>
        )}

        {!loading && !error && items.length > 0 && (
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
              {items.map((i) => (
                <tr key={`${i.medicineId}-${i.batchNumber}`}>
                  <td style={cellStyle}>{i.medicineName}</td>
                  <td style={cellStyle}>{i.batchNumber}</td>
                  <td style={cellStyle}>{i.expiryDate}</td>
                  <td style={cellStyle}>{i.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}