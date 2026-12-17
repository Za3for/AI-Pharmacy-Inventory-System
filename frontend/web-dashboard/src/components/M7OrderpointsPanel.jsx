import { useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { deleteOrderpoint, getOrderpoints, upsertOrderpoint } from '../services/inventoryApi';
import { canApprove, canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, ModalPortal } from './ui';

export default function M7OrderpointsPanel({ branches = [], medicines = [] }) {
  const { tr } = usePreferences();
  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const canEdit = canApprove(user);

  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const defaultBranchId = user?.branchId
    ? String(user.branchId)
    : branches[0]?.id
      ? String(branches[0].id)
      : '';

  const [form, setForm] = useState({
    branchId: defaultBranchId,
    medicineId: '',
    minQuantity: 20,
    maxQuantity: 80,
    orderMultiple: 1,
    leadTimeDays: 3,
  });

  if (!form.branchId && defaultBranchId) {
    setForm((p) => ({ ...p, branchId: defaultBranchId }));
  }

  const loadRules = () => {
    setLoading(true);
    setError('');
    return getOrderpoints()
      .then((res) => setRules(res.items || []))
      .catch((err) => setError(err.message || 'Failed to load reordering rules.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    getOrderpoints()
      .then((res) => {
        if (!active) return;
        setError('');
        setRules(res.items || []);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load reordering rules.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const stats = useMemo(() => {
    const branchSet = new Set(rules.map((r) => r.branch_id));
    const avgMultiple =
      rules.length > 0
        ? (rules.reduce((s, r) => s + Number(r.order_multiple || 1), 0) / rules.length).toFixed(1)
        : '1.0';
    return [
      { label: tr('Active Reordering Rules', 'قواعد إعادة الطلب النشطة'), value: rules.length },
      { label: tr('Branches Configured', 'الفروع المُعدّة'), value: branchSet.size },
      { label: tr('Avg Order Multiple', 'متوسط مضاعف الطلب'), value: `×${avgMultiple}` },
    ];
  }, [rules, tr]);

  const handleSave = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!form.medicineId) {
      setFormError(tr('Please select a medicine.', 'يرجى اختيار الدواء.'));
      return;
    }
    setSubmitting(true);
    try {
      await upsertOrderpoint({
        ...(isAdmin && form.branchId ? { branch_id: Number(form.branchId) } : {}),
        medicine_id: Number(form.medicineId),
        min_quantity: Number(form.minQuantity),
        max_quantity: Number(form.maxQuantity),
        order_multiple: Number(form.orderMultiple),
        lead_time_days: Number(form.leadTimeDays),
        is_active: true,
      });
      setModalOpen(false);
      setNotice(tr('Reordering rule saved successfully.', 'تم حفظ قاعدة إعادة الطلب بنجاح.'));
      await loadRules();
    } catch (err) {
      setFormError(err.message || 'Failed to save rule.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (orderpointId) => {
    try {
      await deleteOrderpoint(orderpointId);
      setNotice(tr('Reordering rule deleted (reverted to global minimum).', 'تم حذف القاعدة والرجوع للحد الأدنى العام.'));
      await loadRules();
    } catch (err) {
      setError(err.message || 'Failed to delete rule.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {notice && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '10px',
            background: 'rgba(16,185,129,0.14)',
            border: '1px solid rgba(16,185,129,0.35)',
            color: '#6ee7b7',
            fontSize: '13px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}
            aria-label="Close notice"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' }}>
        {stats.map((s) => (
          <Card key={s.label} style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600 }}>{s.label}</div>
            <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: 'var(--text-primary)' }}>
              {s.value}
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            marginBottom: '14px',
          }}
        >
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)' }}>
            <SlidersHorizontal size={17} /> {tr('Per-Branch Reordering Rules (Min / Max / Multiple)', 'قواعد إعادة الطلب لكل فرع (Min / Max / Multiple)')}
          </h3>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button variant="secondary" size="sm" onClick={loadRules} disabled={loading}>
              <RefreshCw size={14} /> {tr('Refresh', 'تحديث')}
            </Button>
            {canEdit && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setFormError('');
                  setModalOpen(true);
                }}
              >
                <Plus size={14} /> {tr('Add / Update Rule', 'إضافة / تعديل قاعدة')}
              </Button>
            )}
          </div>
        </div>

        <AsyncState
          loading={loading}
          error={error}
          empty={!loading && rules.length === 0}
          emptyMessage={tr('No custom branch orderpoints yet. Branches default to global medicine minimum stock.', 'لا توجد قواعد مخصصة للفروع بعد. الفروع تستخدم الحد الأدنى العام للدواء تلقائياً.')}
        >
          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>{tr('Branch', 'الفرع')}</th>
                  <th>{tr('Medicine', 'الدواء')}</th>
                  <th>{tr('Min Qty', 'الحد الأدنى')}</th>
                  <th>{tr('Max Target', 'الحد الأقصى')}</th>
                  <th>{tr('Multiple', 'المضاعف')}</th>
                  <th>{tr('Lead Time', 'مدة التوريد')}</th>
                  {canEdit && <th />}
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.orderpoint_id}>
                    <td style={{ fontWeight: 700 }}>{r.branch_name}</td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{r.medicine_name}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {tr('Global Min', 'الحد العام')}: {r.global_minimum_stock} {r.unit}
                      </div>
                    </td>
                    <td style={{ fontWeight: 800 }}>{r.min_quantity}</td>
                    <td>{r.max_quantity > 0 ? r.max_quantity : tr('Auto', 'تلقائي')}</td>
                    <td>×{r.order_multiple}</td>
                    <td>
                      {r.lead_time_days} {tr('days', 'أيام')}
                    </td>
                    {canEdit && (
                      <td>
                        <button
                          type="button"
                          onClick={() => handleDelete(r.orderpoint_id)}
                          style={{ background: 'none', border: 'none', color: '#fb7185', cursor: 'pointer' }}
                          aria-label={tr('Delete rule', 'حذف القاعدة')}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AsyncState>
      </Card>

      {modalOpen && (
        <ModalPortal>
          <div
            className="modal-backdrop"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1200,
              background: 'rgba(2,6,23,0.72)',
              backdropFilter: 'blur(6px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setModalOpen(false);
            }}
          >
            <div
              className="modal-card"
              role="dialog"
              aria-modal="true"
              style={{
                width: '100%',
                maxWidth: '540px',
                background: 'var(--surface-1)',
                border: '1px solid var(--border-strong)',
                borderRadius: '18px',
                padding: '22px',
                boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '16px' }}>
                  <SlidersHorizontal size={18} /> {tr('Set Branch Reordering Rule', 'تحديد قاعدة إعادة الطلب للفرع')}
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close modal"
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={18} />
                </button>
              </div>

              {formError && (
                <div
                  style={{
                    marginBottom: '12px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    background: 'rgba(244,63,94,0.14)',
                    border: '1px solid rgba(244,63,94,0.35)',
                    color: '#fda4af',
                    fontSize: '12.5px',
                  }}
                >
                  {formError}
                </div>
              )}

              <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {isAdmin && (
                  <label className="field-label">
                    {tr('Branch', 'الفرع')}
                    <select
                      className="pill-input"
                      value={form.branchId}
                      onChange={(e) => setForm((p) => ({ ...p, branchId: e.target.value }))}
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="field-label">
                  {tr('Medicine', 'الدواء')}
                  <select
                    className="pill-input"
                    value={form.medicineId}
                    onChange={(e) => setForm((p) => ({ ...p, medicineId: e.target.value }))}
                    required
                  >
                    <option value="">{tr('Select medicine...', 'اختر الدواء...')}</option>
                    {medicines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.unit})
                      </option>
                    ))}
                  </select>
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <label className="field-label">
                    {tr('Min Quantity (Reorder Point)', 'الحد الأدنى (نقطة إعادة الطلب)')}
                    <input
                      className="pill-input"
                      type="number"
                      min={0}
                      value={form.minQuantity}
                      onChange={(e) => setForm((p) => ({ ...p, minQuantity: e.target.value }))}
                      required
                    />
                  </label>
                  <label className="field-label">
                    {tr('Max Quantity (0 = Auto)', 'الحد الأقصى (0 = تلقائي)')}
                    <input
                      className="pill-input"
                      type="number"
                      min={0}
                      value={form.maxQuantity}
                      onChange={(e) => setForm((p) => ({ ...p, maxQuantity: e.target.value }))}
                      required
                    />
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <label className="field-label">
                    {tr('Order Multiple (Pack Size)', 'مضاعف الطلب (حجم العبوة)')}
                    <input
                      className="pill-input"
                      type="number"
                      min={1}
                      value={form.orderMultiple}
                      onChange={(e) => setForm((p) => ({ ...p, orderMultiple: e.target.value }))}
                      required
                    />
                  </label>
                  <label className="field-label">
                    {tr('Lead Time (Days)', 'مدة التوريد (أيام)')}
                    <input
                      className="pill-input"
                      type="number"
                      min={0}
                      max={365}
                      value={form.leadTimeDays}
                      onChange={(e) => setForm((p) => ({ ...p, leadTimeDays: e.target.value }))}
                      required
                    />
                  </label>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                  <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                    {tr('Cancel', 'إلغاء')}
                  </Button>
                  <Button type="submit" variant="primary" disabled={submitting}>
                    {submitting ? tr('Saving...', 'جاري الحفظ...') : tr('Save Rule', 'حفظ القاعدة')}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
