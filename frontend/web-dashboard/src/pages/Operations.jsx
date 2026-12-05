import { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, Plus, ShoppingCart, X } from 'lucide-react';
import {
  createPurchase,
  createTransfer,
  decidePurchase,
  decideTransfer,
  getBranches,
  getMedicines,
  getPurchases,
  getTransfers,
} from '../services/pharmacyApi';
import { canApprove, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';
import { formatDateTime } from '../utils/dateUtils';

export default function Operations() {
  const { tr } = usePreferences();
  const [tab, setTab] = useState('transfers');
  const [transfers, setTransfers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [branches, setBranches] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [selected, setSelected] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const [transferForm, setTransferForm] = useState({ medicineId: '', fromBranchId: '', toBranchId: '', quantity: 10, notes: '' });
  const [purchaseForm, setPurchaseForm] = useState({ medicineId: '', branchId: '', supplier: 'Ibnsina Pharma', quantity: 20, notes: '' });

  const user = getUser();
  const approver = canApprove(user);

  const loadAll = () =>
    Promise.all([
      getTransfers(),
      getPurchases(),
      getBranches().catch(() => ({ items: [] })),
      getMedicines({ limit: 50 }),
    ])
      .then(([tr, pu, br, med]) => {
        setTransfers(tr.items || []);
        setPurchases(pu.items || []);
        setBranches(br.items || []);
        setMedicines(med.items || []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateTransfer = async (e) => {
    e.preventDefault();
    if (!transferForm.medicineId || !transferForm.fromBranchId || !transferForm.toBranchId) return;
    if (transferForm.fromBranchId === transferForm.toBranchId) {
      setError('Source and destination branches must be different.');
      return;
    }
    setError('');
    await createTransfer({ ...transferForm, requestedBy: user?.name });
    setShowForm(false);
    setTransferForm({ medicineId: '', fromBranchId: '', toBranchId: '', quantity: 10, notes: '' });
    await loadAll();
  };

  const handleCreatePurchase = async (e) => {
    e.preventDefault();
    if (!purchaseForm.medicineId || !purchaseForm.branchId) return;
    setError('');
    await createPurchase({ ...purchaseForm, requestedBy: user?.name });
    setShowForm(false);
    setPurchaseForm({ medicineId: '', branchId: '', supplier: 'Ibnsina Pharma', quantity: 20, notes: '' });
    await loadAll();
  };

  const handleDecision = async (kind, id, action) => {
    setBusyId(`${kind}-${id}`);
    try {
      if (kind === 'transfers') {
        await decideTransfer(id, action, user?.name);
      } else {
        await decidePurchase(id, action, user?.name);
      }
      await loadAll();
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
        title={tr('Transfers & Orders', 'التحويلات والطلبات')}
        action={
          <Button onClick={() => setShowForm((v) => !v)}>
            <Plus size={16} /> {showForm ? tr('Close', 'إغلاق') : tab === 'transfers' ? tr('New Transfer', 'تحويل جديد') : tr('New Purchase', 'أمر شراء جديد')}
          </Button>
        }
      />

      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
        <Button variant={tab === 'transfers' ? 'primary' : 'secondary'} onClick={() => { setTab('transfers'); setSelected(null); }}>
          <ArrowLeftRight size={15} /> {tr('Transfers', 'التحويلات')} ({transfers.length})
        </Button>
        <Button variant={tab === 'purchases' ? 'primary' : 'secondary'} onClick={() => { setTab('purchases'); setSelected(null); }}>
          <ShoppingCart size={15} /> {tr('Purchases', 'المشتريات')} ({purchases.length})
        </Button>
      </div>

      {showForm && (
        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
            {tab === 'transfers' ? tr('New Transfer', 'تحويل جديد') : tr('New Purchase Order', 'أمر شراء جديد')}
          </h3>
          {tab === 'transfers' ? (
            <form onSubmit={handleCreateTransfer} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <select required value={transferForm.medicineId} onChange={(e) => setTransferForm({ ...transferForm, medicineId: e.target.value })} className="pill-input">
                <option value="">{tr('Medicine *', 'الدواء *')}</option>
                {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <select required value={transferForm.fromBranchId} onChange={(e) => setTransferForm({ ...transferForm, fromBranchId: e.target.value })} className="pill-input">
                <option value="">{tr('From branch *', 'من فرع *')}</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select required value={transferForm.toBranchId} onChange={(e) => setTransferForm({ ...transferForm, toBranchId: e.target.value })} className="pill-input">
                <option value="">{tr('To branch *', 'إلى فرع *')}</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input type="number" min="1" required value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })} placeholder={tr('Quantity', 'الكمية')} className="pill-input" />
              <input value={transferForm.notes} onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })} placeholder={tr('Notes', 'ملاحظات')} className="pill-input" />
              <div>
                <Button type="submit">{tr('Submit', 'إرسال')}</Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleCreatePurchase} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <select required value={purchaseForm.medicineId} onChange={(e) => setPurchaseForm({ ...purchaseForm, medicineId: e.target.value })} className="pill-input">
                <option value="">Medicine *</option>
                {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <select required value={purchaseForm.branchId} onChange={(e) => setPurchaseForm({ ...purchaseForm, branchId: e.target.value })} className="pill-input">
                <option value="">Branch *</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input value={purchaseForm.supplier} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplier: e.target.value })} placeholder="Supplier" className="pill-input" />
              <input type="number" min="1" required value={purchaseForm.quantity} onChange={(e) => setPurchaseForm({ ...purchaseForm, quantity: e.target.value })} placeholder="Quantity" className="pill-input" />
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
          <AsyncState loading={loading} error={error} empty={!loading && rows.length === 0}>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Medicine</th>
                    <th>{tab === 'transfers' ? 'Route' : 'Branch / Supplier'}</th>
                    <th>Qty</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} onClick={() => setSelected(row)} style={{ cursor: 'pointer' }}>
                      <td>#{row.id}</td>
                      <td style={{ fontWeight: 600 }}>{row.medicineName}</td>
                      <td>
                        {tab === 'transfers'
                          ? `${row.fromBranchName} → ${row.toBranchName}`
                          : `${row.branchName} (${row.supplier})`}
                      </td>
                      <td>{row.quantity}</td>
                      <td><StatusBadge status={row.status} /></td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {row.status === 'pending' && approver ? (
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <Button
                              variant="success"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              disabled={busyId === `${tab}-${row.id}`}
                              onClick={() => handleDecision(tab, row.id, 'approve')}
                            >
                              <Check size={13} /> Approve
                            </Button>
                            <Button
                              variant="danger"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              disabled={busyId === `${tab}-${row.id}`}
                              onClick={() => handleDecision(tab, row.id, 'reject')}
                            >
                              <X size={13} /> Reject
                            </Button>
                          </div>
                        ) : (
                          <Button variant="secondary" style={{ padding: '5px 12px', fontSize: '12px' }} onClick={() => setSelected(row)}>
                            Details
                          </Button>
                        )}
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
              <StatusBadge status={selected.status} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
              <div><strong style={{ color: 'var(--text-primary)' }}>Medicine:</strong> {selected.medicineName}</div>
              <div><strong style={{ color: 'var(--text-primary)' }}>Quantity:</strong> {selected.quantity} units</div>
              {tab === 'transfers' ? (
                <>
                  <div><strong style={{ color: 'var(--text-primary)' }}>From:</strong> {selected.fromBranchName}</div>
                  <div><strong style={{ color: 'var(--text-primary)' }}>To:</strong> {selected.toBranchName}</div>
                  <div><strong style={{ color: 'var(--text-primary)' }}>Batch:</strong> {selected.batchNumber || '-'}</div>
                </>
              ) : (
                <>
                  <div><strong style={{ color: 'var(--text-primary)' }}>Branch:</strong> {selected.branchName}</div>
                  <div><strong style={{ color: 'var(--text-primary)' }}>Supplier:</strong> {selected.supplier}</div>
                  <div><strong style={{ color: 'var(--text-primary)' }}>Est. Cost:</strong> EGP {selected.estimatedCostEgp?.toLocaleString()}</div>
                </>
              )}
              <div><strong style={{ color: 'var(--text-primary)' }}>Requested By:</strong> {selected.requestedBy}</div>
              <div><strong style={{ color: 'var(--text-primary)' }}>Created:</strong> {formatDateTime(selected.createdAt)}</div>
              <div><strong style={{ color: 'var(--text-primary)' }}>Notes:</strong> {selected.notes || 'None'}</div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
