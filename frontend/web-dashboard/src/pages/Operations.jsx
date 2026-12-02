import { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, Plus, ShoppingCart, Truck, X } from 'lucide-react';
import {
  actOnPurchase,
  actOnTransfer,
  createPurchase,
  createTransfer,
  getBranches,
  getMedicines,
  getPurchaseDetail,
  getPurchases,
  getSuppliers,
  getTransferDetail,
  getTransfers,
} from '../services/pharmacyApi';
import { getNetworkInventory } from '../services/inventoryApi';
import { canApprove, getUser } from '../services/authStore';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';
import { formatDateTime } from '../utils/dateUtils';

export default function Operations() {
  const [tab, setTab] = useState('transfers');
  const [transfers, setTransfers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [branches, setBranches] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const [transferForm, setTransferForm] = useState({ fromBranchId: '', toBranchId: '', batchId: '', quantity: 10, notes: '' });
  const [purchaseForm, setPurchaseForm] = useState({ branchId: '', supplierId: '', medicineId: '', quantity: 20, unitCost: 50, notes: '' });

  const approver = canApprove(getUser());

  const loadLists = (branchList = branches) =>
    Promise.all([getTransfers(), getPurchases(), getNetworkInventory(branchList).catch(() => ({ items: [] }))])
      .then(([tr, pu, inv]) => {
        setTransfers(tr.items || []);
        setPurchases(pu.items || []);
        setInventoryItems(inv.items || []);
      })
      .catch((err) => setError(err.message));

  const loadAll = () =>
    Promise.all([
      getBranches().then((br) => {
        const list = br.items || [];
        setBranches(list);
        return loadLists(list);
      }),
      getMedicines({ limit: 100 }).then((med) => setMedicines(med.allItems || med.items || [])),
      getSuppliers().then((sup) => setSuppliers(sup || [])).catch(() => {}),
    ])
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const availableBatches = inventoryItems.filter(
    (i) =>
      (!transferForm.fromBranchId || String(i.branchId) === String(transferForm.fromBranchId)) &&
      i.availableQuantity > 0 &&
      !i.isExpired
  );

  const handleSelectRow = async (row) => {
    setSelected(row);
    setError('');
    try {
      const detail = tab === 'transfers' ? await getTransferDetail(row.id) : await getPurchaseDetail(row.id);
      setSelected(detail);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateTransfer = async (e) => {
    e.preventDefault();
    if (!transferForm.fromBranchId || !transferForm.toBranchId || !transferForm.batchId) return;
    if (transferForm.fromBranchId === transferForm.toBranchId) {
      setError('Source and destination branches must be different.');
      return;
    }
    setError('');
    try {
      await createTransfer(transferForm);
      setShowForm(false);
      setTransferForm({ fromBranchId: '', toBranchId: '', batchId: '', quantity: 10, notes: '' });
      await loadLists();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreatePurchase = async (e) => {
    e.preventDefault();
    if (!purchaseForm.medicineId || !purchaseForm.supplierId) return;
    setError('');
    try {
      await createPurchase(purchaseForm);
      setShowForm(false);
      setPurchaseForm({ branchId: '', supplierId: '', medicineId: '', quantity: 20, unitCost: 50, notes: '' });
      await loadLists();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAction = async (kind, id, action) => {
    setBusyId(`${kind}-${id}`);
    setError('');
    try {
      if (kind === 'transfers') {
        await actOnTransfer(id, action);
      } else {
        await actOnPurchase(id, action);
      }
      await loadLists();
      setSelected(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const rows = tab === 'transfers' ? transfers : purchases;

  return (
    <div>
      <PageHeader
        title="Transfers & Orders"
        action={
          <Button onClick={() => setShowForm((v) => !v)}>
            <Plus size={16} /> {showForm ? 'Close' : tab === 'transfers' ? 'New Transfer' : 'New Purchase'}
          </Button>
        }
      />

      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
        <Button variant={tab === 'transfers' ? 'primary' : 'secondary'} onClick={() => { setTab('transfers'); setSelected(null); }}>
          <ArrowLeftRight size={15} /> Transfers ({transfers.length})
        </Button>
        <Button variant={tab === 'purchases' ? 'primary' : 'secondary'} onClick={() => { setTab('purchases'); setSelected(null); }}>
          <ShoppingCart size={15} /> Purchases ({purchases.length})
        </Button>
      </div>

      {showForm && (
        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
            {tab === 'transfers' ? 'New Transfer' : 'New Purchase Order'}
          </h3>
          {tab === 'transfers' ? (
            <form onSubmit={handleCreateTransfer} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <select
                required
                value={transferForm.fromBranchId}
                onChange={(e) => setTransferForm({ ...transferForm, fromBranchId: e.target.value, batchId: '' })}
                className="pill-input"
              >
                <option value="">From branch *</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select
                required
                value={transferForm.toBranchId}
                onChange={(e) => setTransferForm({ ...transferForm, toBranchId: e.target.value })}
                className="pill-input"
              >
                <option value="">To branch *</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select
                required
                value={transferForm.batchId}
                onChange={(e) => setTransferForm({ ...transferForm, batchId: e.target.value })}
                className="pill-input"
              >
                <option value="">Select usable batch *</option>
                {availableBatches.map((item) => (
                  <option key={`${item.branchId}-${item.batchId}`} value={item.batchId}>
                    {item.medicineName} ({item.batchNumber}) — {item.availableQuantity} avail
                  </option>
                ))}
              </select>
              <input type="number" min="1" required value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })} placeholder="Quantity" className="pill-input" />
              <input value={transferForm.notes} onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })} placeholder="Notes" className="pill-input" />
              <div>
                <Button type="submit">Submit</Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleCreatePurchase} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <select required value={purchaseForm.branchId} onChange={(e) => setPurchaseForm({ ...purchaseForm, branchId: e.target.value })} className="pill-input">
                <option value="">Branch *</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select required value={purchaseForm.supplierId} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierId: e.target.value })} className="pill-input">
                <option value="">Supplier *</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <select required value={purchaseForm.medicineId} onChange={(e) => setPurchaseForm({ ...purchaseForm, medicineId: e.target.value })} className="pill-input">
                <option value="">Medicine *</option>
                {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input type="number" min="1" required value={purchaseForm.quantity} onChange={(e) => setPurchaseForm({ ...purchaseForm, quantity: e.target.value })} placeholder="Quantity" className="pill-input" />
              <input type="number" min="0" step="0.01" required value={purchaseForm.unitCost} onChange={(e) => setPurchaseForm({ ...purchaseForm, unitCost: e.target.value })} placeholder="Unit Cost (EGP)" className="pill-input" />
              <input value={purchaseForm.notes} onChange={(e) => setPurchaseForm({ ...purchaseForm, notes: e.target.value })} placeholder="Notes" className="pill-input" />
              <div>
                <Button type="submit">Submit</Button>
              </div>
            </form>
          )}
        </Card>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: selected ? '2fr 1fr' : '1fr', gap: '16px' }}>
        <Card>
          {error && rows.length > 0 && (
            <p role="alert" style={{ color: '#dc2626', fontSize: '13.5px', marginBottom: '12px' }}>
              {error}
            </p>
          )}
          <AsyncState loading={loading} error={rows.length === 0 ? error : ''} empty={!loading && rows.length === 0}>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>{tab === 'transfers' ? 'Route' : 'Branch / Supplier'}</th>
                    <th>{tab === 'transfers' ? 'Requested By' : 'Total Cost'}</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} onClick={() => handleSelectRow(row)} style={{ cursor: 'pointer' }}>
                      <td style={{ fontWeight: 600 }}>#{row.id}</td>
                      <td>
                        {tab === 'transfers'
                          ? `${row.fromBranchName} → ${row.toBranchName}`
                          : `${row.branchName} (${row.supplier})`}
                      </td>
                      <td>
                        {tab === 'transfers'
                          ? row.requestedBy
                          : `EGP ${Number(row.estimatedCostEgp || 0).toLocaleString()}`}
                      </td>
                      <td><StatusBadge status={row.status} /></td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {row.status === 'pending' && approver && (
                            <>
                              <Button
                                variant="success"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                disabled={busyId === `${tab}-${row.id}`}
                                onClick={() => handleAction(tab, row.id, 'approve')}
                              >
                                <Check size={13} /> Approve
                              </Button>
                              <Button
                                variant="danger"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                disabled={busyId === `${tab}-${row.id}`}
                                onClick={() => handleAction(tab, row.id, 'reject')}
                              >
                                <X size={13} /> Reject
                              </Button>
                            </>
                          )}
                          {tab === 'transfers' && row.status === 'approved' && (
                            <Button
                              variant="primary"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              disabled={busyId === `${tab}-${row.id}`}
                              onClick={() => handleAction(tab, row.id, 'dispatch')}
                            >
                              <Truck size={13} /> Dispatch
                            </Button>
                          )}
                          {tab === 'transfers' && row.status === 'in_transit' && (
                            <Button
                              variant="success"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              disabled={busyId === `${tab}-${row.id}`}
                              onClick={() => handleAction(tab, row.id, 'complete')}
                            >
                              <Check size={13} /> Complete
                            </Button>
                          )}
                          {['pending', 'approved'].includes(row.status) && (
                            <Button
                              variant="danger"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              disabled={busyId === `${tab}-${row.id}`}
                              onClick={() => handleAction(tab, row.id, 'cancel')}
                            >
                              <X size={13} /> Cancel
                            </Button>
                          )}
                          <Button variant="secondary" style={{ padding: '5px 12px', fontSize: '12px' }} onClick={() => handleSelectRow(row)}>
                            Details
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </AsyncState>
        </Card>

        {selected && (
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Request #{selected.id}</h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <StatusBadge status={selected.status} />
                <Button variant="secondary" style={{ padding: '4px 8px', fontSize: '12px' }} onClick={() => setSelected(null)}>
                  <X size={13} />
                </Button>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
              {tab === 'transfers' ? (
                <>
                  <div><strong style={{ color: 'var(--text-primary)' }}>From:</strong> {selected.fromBranchName}</div>
                  <div><strong style={{ color: 'var(--text-primary)' }}>To:</strong> {selected.toBranchName}</div>
                </>
              ) : (
                <>
                  <div><strong style={{ color: 'var(--text-primary)' }}>Branch:</strong> {selected.branchName}</div>
                  <div><strong style={{ color: 'var(--text-primary)' }}>Supplier:</strong> {selected.supplier}</div>
                  <div><strong style={{ color: 'var(--text-primary)' }}>Total Cost:</strong> EGP {Number(selected.estimatedCostEgp || 0).toLocaleString()}</div>
                </>
              )}
              <div><strong style={{ color: 'var(--text-primary)' }}>Requested By:</strong> {selected.requestedBy}</div>
              <div><strong style={{ color: 'var(--text-primary)' }}>Created:</strong> {formatDateTime(selected.createdAt)}</div>
              <div><strong style={{ color: 'var(--text-primary)' }}>Notes:</strong> {selected.notes || 'None'}</div>
              {selected.items?.length > 0 && (
                <div style={{ marginTop: '6px', paddingTop: '8px', borderTop: '1px solid var(--border-soft)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>Items:</strong>
                  <ul style={{ listStyle: 'none', marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {selected.items.map((it, idx) => (
                      <li key={idx}>
                        • {it.medicineName} — {it.quantity} units{it.batchNumber ? ` (${it.batchNumber})` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
