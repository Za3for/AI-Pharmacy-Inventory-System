import { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Lock, MapPin, Plus, RefreshCw, ShieldAlert, Snowflake, Warehouse, X } from 'lucide-react';
import {
  createBranchLocation,
  getBranchLocations,
  getLocationMoves,
  getLocationStock,
  moveLocationStock,
} from '../services/inventoryApi';
import { canApprove, canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, ModalPortal } from './ui';
import { formatDateTime } from '../utils/dateUtils';

const LOC_TYPES = [
  { value: 'shelf', en: 'Dispensing Shelf', ar: 'رف صرف', color: '#38bdf8', icon: MapPin },
  { value: 'fridge', en: 'Cold-Chain Fridge', ar: 'ثلاجة تبريد', color: '#60a5fa', icon: Snowflake },
  { value: 'vault', en: 'Controlled Vault', ar: 'خزنة أدوية جدول', color: '#a78bfa', icon: Lock },
  { value: 'quarantine', en: 'Quarantine (Non-Sellable)', ar: 'حجر صحي (غير قابل للبيع)', color: '#fb7185', icon: ShieldAlert },
  { value: 'storage', en: 'Back Storage', ar: 'مخزن خلفي', color: '#94a3b8', icon: Warehouse },
];

export default function M8LocationsPanel({ branches = [], fullInventory = [] }) {
  const { lang, tr } = usePreferences();
  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const canCreateLoc = canApprove(user);
  const canMove = ['admin', 'manager', 'inventory_staff', 'central_management', 'system_admin', 'branch_manager'].includes(
    String(user?.role || '').toLowerCase(),
  );

  const [locations, setLocations] = useState([]);
  const [stockRows, setStockRows] = useState([]);
  const [moves, setMoves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const defaultBranchId = user?.branchId
    ? String(user.branchId)
    : branches[0]?.id
      ? String(branches[0].id)
      : '';

  const [locForm, setLocForm] = useState({
    branchId: defaultBranchId,
    location_code: '',
    location_name: '',
    location_type: 'fridge',
    temperature_range: '2°C - 8°C',
    is_default: false,
  });

  const [moveForm, setMoveForm] = useState({
    branchId: defaultBranchId,
    batchId: '',
    fromLocationId: '',
    toLocationId: '',
    quantity: 1,
    notes: '',
  });

  if (!locForm.branchId && defaultBranchId) {
    setLocForm((p) => ({ ...p, branchId: defaultBranchId }));
  }
  if (!moveForm.branchId && defaultBranchId) {
    setMoveForm((p) => ({ ...p, branchId: defaultBranchId }));
  }

  const loadAll = () => {
    setLoading(true);
    setError('');
    return Promise.all([
      getBranchLocations(),
      getLocationStock(),
      getLocationMoves(),
    ])
      .then(([locRes, stkRes, movRes]) => {
        setLocations(locRes.items || []);
        setStockRows(stkRes.items || []);
        setMoves(movRes.items || []);
      })
      .catch((err) => setError(err.message || 'Failed to load sub-locations.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      getBranchLocations(),
      getLocationStock(),
      getLocationMoves(),
    ])
      .then(([locRes, stkRes, movRes]) => {
        if (!active) return;
        setError('');
        setLocations(locRes.items || []);
        setStockRows(stkRes.items || []);
        setMoves(movRes.items || []);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load sub-locations.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!addOpen && !moveOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setAddOpen(false);
        setMoveOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [addOpen, moveOpen]);

  const moveBranchLocations = useMemo(() => {
    const bId = Number(moveForm.branchId);
    return locations.filter((l) => (!bId || Number(l.branch_id) === bId) && l.is_active);
  }, [locations, moveForm.branchId]);

  const moveBranchBatches = useMemo(() => {
    const bId = Number(moveForm.branchId);
    return fullInventory.filter((i) => (!bId || Number(i.branchId) === bId) && i.quantity > 0);
  }, [fullInventory, moveForm.branchId]);

  const kpis = useMemo(() => {
    const totalAllocated = locations.reduce((s, l) => s + Number(l.total_units || 0), 0);
    const coldVault = locations
      .filter((l) => l.location_type === 'fridge' || l.location_type === 'vault')
      .reduce((s, l) => s + Number(l.total_units || 0), 0);
    const quarantined = locations
      .filter((l) => !l.is_sellable)
      .reduce((s, l) => s + Number(l.total_units || 0), 0);
    return [
      { label: tr('Sub-Locations', 'المواقع الداخلية'), value: locations.length },
      { label: tr('Allocated Units', 'الوحدات المُسكّنة'), value: totalAllocated.toLocaleString() },
      { label: tr('Fridge / Vault Units', 'الثلاجة والخزنة'), value: coldVault.toLocaleString() },
      { label: tr('Quarantined (Blocked)', 'الحجر الصحي (موقوف)'), value: quarantined.toLocaleString() },
    ];
  }, [locations, tr]);

  const handleCreateLocation = async (e) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      await createBranchLocation({
        ...(isAdmin && locForm.branchId ? { branch_id: Number(locForm.branchId) } : {}),
        location_code: locForm.location_code.trim(),
        location_name: locForm.location_name.trim(),
        location_type: locForm.location_type,
        temperature_range: locForm.temperature_range.trim() || null,
        is_sellable: locForm.location_type !== 'quarantine',
        is_default: locForm.is_default,
      });
      setAddOpen(false);
      setLocForm((p) => ({ ...p, location_code: '', location_name: '', is_default: false }));
      setNotice(tr('Sub-location created successfully.', 'تم إنشاء الموقع الداخلي بنجاح.'));
      await loadAll();
    } catch (err) {
      setFormError(err.message || 'Failed to create location.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMoveStock = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!moveForm.batchId || !moveForm.toLocationId) {
      setFormError(tr('Please select both batch and destination location.', 'يرجى اختيار الدفعة والموقع الهدف.'));
      return;
    }
    setSubmitting(true);
    try {
      await moveLocationStock({
        ...(isAdmin && moveForm.branchId ? { branch_id: Number(moveForm.branchId) } : {}),
        batch_id: Number(moveForm.batchId),
        from_location_id: moveForm.fromLocationId ? Number(moveForm.fromLocationId) : null,
        to_location_id: Number(moveForm.toLocationId),
        quantity: Number(moveForm.quantity),
        notes: moveForm.notes.trim() || null,
      });
      setMoveOpen(false);
      setMoveForm((p) => ({ ...p, batchId: '', fromLocationId: '', toLocationId: '', quantity: 1, notes: '' }));
      setNotice(tr('Stock moved between sub-locations successfully.', 'تم نقل المخزون بين المواقع الداخلية بنجاح.'));
      await loadAll();
    } catch (err) {
      setFormError(err.message || 'Failed to move stock.');
    } finally {
      setSubmitting(false);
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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '12px' }}>
        {kpis.map((k) => (
          <Card key={k.label} style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600 }}>{k.label}</div>
            <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: 'var(--text-primary)' }}>
              {k.value}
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
            <MapPin size={17} /> {tr('Branch Sub-Locations (Shelf / Fridge / Vault / Quarantine)', 'المواقع الداخلية للفروع (رف / ثلاجة / خزنة / حجر صحي)')}
          </h3>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant="secondary" size="sm" onClick={loadAll} disabled={loading}>
              <RefreshCw size={14} /> {tr('Refresh', 'تحديث')}
            </Button>
            {canMove && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setFormError('');
                  setMoveOpen(true);
                }}
              >
                <ArrowRightLeft size={14} /> {tr('Move Stock', 'نقل داخلي')}
              </Button>
            )}
            {canCreateLoc && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setFormError('');
                  setAddOpen(true);
                }}
              >
                <Plus size={14} /> {tr('Add Location', 'إضافة موقع')}
              </Button>
            )}
          </div>
        </div>

        <AsyncState loading={loading} error={error} empty={!loading && locations.length === 0}>
          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>{tr('Branch', 'الفرع')}</th>
                  <th>{tr('Location', 'الموقع')}</th>
                  <th>{tr('Type', 'النوع')}</th>
                  <th>{tr('Temp', 'الحرارة')}</th>
                  <th>{tr('Status', 'الحالة')}</th>
                  <th>{tr('Units Stored', 'الوحدات')}</th>
                </tr>
              </thead>
              <tbody>
                {locations.map((loc) => {
                  const meta = LOC_TYPES.find((t) => t.value === loc.location_type) || LOC_TYPES[0];
                  return (
                    <tr key={loc.location_id}>
                      <td>{loc.branch_name}</td>
                      <td>
                        <div style={{ fontWeight: 700 }}>
                          {loc.location_name}{' '}
                          {loc.is_default ? (
                            <span style={{ fontSize: '10.5px', color: '#34d399', fontWeight: 700 }}>
                              ({tr('Default', 'افتراضي')})
                            </span>
                          ) : null}
                        </div>
                        <div style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--text-muted)' }}>
                          {loc.location_code}
                        </div>
                      </td>
                      <td>
                        <span style={{ fontWeight: 700, color: meta.color, fontSize: '12px' }}>
                          {tr(meta.en, meta.ar)}
                        </span>
                      </td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{loc.temperature_range || '—'}</td>
                      <td>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: loc.is_sellable ? 'rgba(16,185,129,0.16)' : 'rgba(244,63,94,0.16)',
                            color: loc.is_sellable ? '#6ee7b7' : '#fda4af',
                          }}
                        >
                          {loc.is_sellable ? tr('Sellable', 'قابل للبيع') : tr('Blocked (Quarantine)', 'موقوف عن البيع')}
                        </span>
                      </td>
                      <td style={{ fontWeight: 800 }}>
                        {Number(loc.total_units || 0).toLocaleString()} ({loc.batch_count} {tr('batches', 'دفعات')})
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </AsyncState>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
        <Card>
          <h4 style={{ margin: '0 0 12px', fontSize: '14.5px', fontWeight: 800 }}>
            {tr('Allocated Stock by Location', 'توزيع الدفعات على المواقع')}
          </h4>
          {stockRows.length === 0 ? (
            <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
              {tr('No batches explicitly allocated yet. Use "Move Stock" to place batches into Fridge, Vault, or Quarantine.', 'لم يتم تسكين دفعات محددة بعد. استخدم "نقل داخلي" لنقل أي دفعة للثلاجة أو الخزنة أو الحجر الصحي.')}
            </div>
          ) : (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Medicine / Batch', 'الدواء / الدفعة')}</th>
                    <th>{tr('Location', 'الموقع')}</th>
                    <th>{tr('Qty', 'الكمية')}</th>
                  </tr>
                </thead>
                <tbody>
                  {stockRows.map((s) => (
                    <tr key={s.loc_stock_id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{s.medicine_name}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{s.batch_number}</div>
                      </td>
                      <td>
                        <span style={{ fontWeight: 700, color: s.is_sellable ? 'var(--text-primary)' : '#fda4af' }}>
                          {s.location_name}
                        </span>
                      </td>
                      <td style={{ fontWeight: 800 }}>{s.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <h4 style={{ margin: '0 0 12px', fontSize: '14.5px', fontWeight: 800 }}>
            {tr('Recent Internal Location Moves', 'أحدث حركات النقل الداخلي')}
          </h4>
          {moves.length === 0 ? (
            <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
              {tr('No internal location transfers recorded yet.', 'لا توجد حركات نقل داخلي مسجلة حتى الآن.')}
            </div>
          ) : (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Batch', 'الدفعة')}</th>
                    <th>{tr('Route', 'المسار')}</th>
                    <th>{tr('Qty', 'الكمية')}</th>
                    <th>{tr('Date', 'التاريخ')}</th>
                  </tr>
                </thead>
                <tbody>
                  {moves.slice(0, 15).map((m) => (
                    <tr key={m.move_id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{m.medicine_name}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{m.batch_number}</div>
                      </td>
                      <td style={{ fontSize: '12px' }}>
                        {m.from_location_name || tr('Unallocated', 'غير مسكّن')} → <strong>{m.to_location_name}</strong>
                      </td>
                      <td style={{ fontWeight: 800 }}>{m.quantity}</td>
                      <td style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{formatDateTime(m.created_at, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {addOpen && (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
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
              if (e.target === e.currentTarget) setAddOpen(false);
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '500px',
                background: 'var(--surface-1)',
                border: '1px solid var(--border-strong)',
                borderRadius: '18px',
                padding: '22px',
                boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                  {tr('Add Internal Sub-Location', 'إضافة موقع داخلي جديد')}
                </h3>
                <button type="button" onClick={() => setAddOpen(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              {formError && (
                <div style={{ marginBottom: '10px', padding: '8px 12px', borderRadius: '10px', background: 'rgba(244,63,94,0.14)', color: '#fda4af', fontSize: '12.5px' }}>
                  {formError}
                </div>
              )}
              <form onSubmit={handleCreateLocation} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {isAdmin && (
                  <label className="field-label">
                    {tr('Branch', 'الفرع')}
                    <select className="pill-input" value={locForm.branchId} onChange={(e) => setLocForm((p) => ({ ...p, branchId: e.target.value }))}>
                      {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  </label>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <label className="field-label">
                    {tr('Code *', 'الكود *')}
                    <input className="pill-input" required placeholder="FRIDGE-02" value={locForm.location_code} onChange={(e) => setLocForm((p) => ({ ...p, location_code: e.target.value }))} />
                  </label>
                  <label className="field-label">
                    {tr('Type', 'النوع')}
                    <select className="pill-input" value={locForm.location_type} onChange={(e) => setLocForm((p) => ({ ...p, location_type: e.target.value }))}>
                      {LOC_TYPES.map((t) => <option key={t.value} value={t.value}>{tr(t.en, t.ar)}</option>)}
                    </select>
                  </label>
                </div>
                <label className="field-label">
                  {tr('Location Name *', 'اسم الموقع *')}
                  <input className="pill-input" required placeholder={tr('Insulin Cold Fridge #2', 'ثلاجة الأنسولين #2')} value={locForm.location_name} onChange={(e) => setLocForm((p) => ({ ...p, location_name: e.target.value }))} />
                </label>
                <label className="field-label">
                  {tr('Temperature Range', 'نطاق الحرارة')}
                  <input className="pill-input" placeholder="2°C - 8°C" value={locForm.temperature_range} onChange={(e) => setLocForm((p) => ({ ...p, temperature_range: e.target.value }))} />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={locForm.is_default} onChange={(e) => setLocForm((p) => ({ ...p, is_default: e.target.checked }))} />
                  {tr('Set as branch default put-away location', 'تعيين كموقع افتراضي للفرع')}
                </label>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                  <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
                  <Button type="submit" disabled={submitting}>{submitting ? tr('Saving...', 'جاري الحفظ...') : tr('Create Location', 'إنشاء الموقع')}</Button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {moveOpen && (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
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
              if (e.target === e.currentTarget) setMoveOpen(false);
            }}
          >
            <div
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                  {tr('Move Stock Between Sub-Locations', 'نقل مخزون بين المواقع الداخلية')}
                </h3>
                <button type="button" onClick={() => setMoveOpen(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              {formError && (
                <div style={{ marginBottom: '10px', padding: '8px 12px', borderRadius: '10px', background: 'rgba(244,63,94,0.14)', color: '#fda4af', fontSize: '12.5px' }}>
                  {formError}
                </div>
              )}
              <form onSubmit={handleMoveStock} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {isAdmin && (
                  <label className="field-label">
                    {tr('Branch', 'الفرع')}
                    <select className="pill-input" value={moveForm.branchId} onChange={(e) => setMoveForm((p) => ({ ...p, branchId: e.target.value, batchId: '', fromLocationId: '', toLocationId: '' }))}>
                      {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  </label>
                )}
                <label className="field-label">
                  {tr('Batch *', 'الدفعة *')}
                  <select className="pill-input" required value={moveForm.batchId} onChange={(e) => setMoveForm((p) => ({ ...p, batchId: e.target.value }))}>
                    <option value="">{tr('Select batch...', 'اختر الدفعة...')}</option>
                    {moveBranchBatches.map((inv) => (
                      <option key={`${inv.branchId}-${inv.batchId}`} value={inv.batchId}>
                        {inv.medicineName} — {inv.batchNumber} (Qty: {inv.quantity})
                      </option>
                    ))}
                  </select>
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <label className="field-label">
                    {tr('From Location', 'من موقع')}
                    <select className="pill-input" value={moveForm.fromLocationId} onChange={(e) => setMoveForm((p) => ({ ...p, fromLocationId: e.target.value }))}>
                      <option value="">{tr('Unallocated Stock (Put-away)', 'رصيد غير مسكّن (تسكين أولي)')}</option>
                      {moveBranchLocations.map((l) => (
                        <option key={l.location_id} value={l.location_id}>
                          {l.location_name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field-label">
                    {tr('To Location *', 'إلى موقع *')}
                    <select className="pill-input" required value={moveForm.toLocationId} onChange={(e) => setMoveForm((p) => ({ ...p, toLocationId: e.target.value }))}>
                      <option value="">{tr('Select destination...', 'اختر الموقع الهدف...')}</option>
                      {moveBranchLocations.map((l) => (
                        <option key={l.location_id} value={l.location_id}>
                          {l.location_name} {!l.is_sellable ? '(Quarantine)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '10px' }}>
                  <label className="field-label">
                    {tr('Quantity *', 'الكمية *')}
                    <input className="pill-input" type="number" min={1} required value={moveForm.quantity} onChange={(e) => setMoveForm((p) => ({ ...p, quantity: e.target.value }))} />
                  </label>
                  <label className="field-label">
                    {tr('Notes', 'ملاحظات')}
                    <input className="pill-input" placeholder={tr('Reason for move...', 'سبب النقل الداخلي...')} value={moveForm.notes} onChange={(e) => setMoveForm((p) => ({ ...p, notes: e.target.value }))} />
                  </label>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                  <Button type="button" variant="secondary" onClick={() => setMoveOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
                  <Button type="submit" disabled={submitting}>{submitting ? tr('Moving...', 'جاري النقل...') : tr('Confirm Move', 'تأكيد النقل')}</Button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
