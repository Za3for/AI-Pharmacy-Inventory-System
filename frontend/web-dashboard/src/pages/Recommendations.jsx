import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Plus, Send, XCircle } from 'lucide-react';
import {
  decideRecommendation,
  getMedicines,
  getNotifications,
  getRecommendations,
  markNotificationRead,
  reportBranchShortage,
  sendRecommendationToAdmin,
} from '../services/pharmacyApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';

export default function Recommendations() {
  const { lang } = usePreferences();
  const [items, setItems] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [sentIds, setSentIds] = useState({});
  const [noteById, setNoteById] = useState({});

  const [showReportForm, setShowReportForm] = useState(false);
  const [shortageForm, setShortageForm] = useState({ medicineId: '', quantity: 10, notes: '' });

  const user = getUser();
  const isAdmin = canManageAdmin(user);

  const load = () =>
    Promise.all([
      getRecommendations(),
      isAdmin ? getNotifications().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      !isAdmin ? getMedicines({ limit: 50 }).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
    ])
      .then(([recRes, notifRes, medRes]) => {
        setItems(recRes.items || []);
        setNotifications((notifRes.items || []).filter((n) => !n.is_read));
        const medList = medRes.items || [];
        setMedicines(medList);
        if (medList.length > 0 && !shortageForm.medicineId) {
          setShortageForm((prev) => ({ ...prev, medicineId: String(medList[0].id) }));
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const handleDecision = async (id, action, notificationId = null) => {
    setBusyId(id);
    setError('');
    try {
      await decideRecommendation(id, action, user?.name);
      if (notificationId) {
        await markNotificationRead(notificationId).catch(() => {});
      }
      setNotice(
        lang === 'ar'
          ? action === 'approve'
            ? `تمت الموافقة على الطلب #${id} وتنفيذه في النظام.`
            : `تم رفض الطلب #${id}.`
          : action === 'approve'
            ? `Request #${id} approved and executed.`
            : `Request #${id} rejected.`,
      );
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleSendToAdmin = async (id) => {
    setBusyId(id);
    setError('');
    setNotice('');
    try {
      await sendRecommendationToAdmin(id, noteById[id] || '');
      setSentIds((prev) => ({ ...prev, [id]: true }));
      setNotice(
        lang === 'ar'
          ? `تم إرسال الطلب إلى الأدمن باسم ${user?.name || 'المستخدم'}.`
          : `Request sent to Admin under ${user?.name || 'your account'}.`,
      );
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleReportShortage = async (e) => {
    e.preventDefault();
    if (!shortageForm.medicineId) return;
    setBusyId('report');
    setError('');
    setNotice('');
    try {
      await reportBranchShortage(shortageForm);
      setShowReportForm(false);
      setShortageForm((prev) => ({ ...prev, quantity: 10, notes: '' }));
      setNotice(
        lang === 'ar'
          ? `تم إرسال بلاغ النواقص للأدمن باسم ${user?.name || 'المستخدم'}.`
          : `Shortage report sent to Admin under ${user?.name || 'your account'}.`,
      );
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const filtered = filter === 'all' ? items : items.filter((r) => r.status === filter);

  return (
    <div>
      <PageHeader
        title={lang === 'ar' ? 'توصيات الذكاء الاصطناعي' : 'Recommendations'}
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {!isAdmin && (
              <Button onClick={() => setShowReportForm((v) => !v)}>
                <Plus size={15} /> {lang === 'ar' ? 'إبلاغ الأدمن بنواقص' : 'Report Shortage to Admin'}
              </Button>
            )}
            {['all', 'pending', 'approved', 'rejected'].map((status) => (
              <Button
                key={status}
                variant={filter === status ? 'primary' : 'secondary'}
                onClick={() => setFilter(status)}
                style={{ textTransform: 'capitalize' }}
              >
                {status}
              </Button>
            ))}
          </div>
        }
      />

      {notice && (
        <Card style={{ marginBottom: '14px', borderColor: 'var(--forest)' }}>
          <p style={{ margin: 0, color: 'var(--forest)', fontWeight: 600, fontSize: '13.5px' }}>{notice}</p>
        </Card>
      )}

      {/* Admin Escalation Notifications from Branch Staff */}
      {isAdmin && notifications.length > 0 && (
        <Card style={{ marginBottom: '16px', borderColor: 'rgba(248, 113, 113, 0.38)', backgroundColor: 'rgba(248, 113, 113, 0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
            <span
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '999px',
                backgroundColor: 'rgba(248, 113, 113, 0.18)',
                border: '1px solid rgba(248, 113, 113, 0.4)',
                color: '#f87171',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Bell size={16} />
            </span>
            <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700, color: '#fecaca' }}>
              {lang === 'ar' ? 'طلبات وتنبيهات الفروع للأدمن' : 'Branch Requests & AI Escalations'} ({notifications.length})
            </h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {notifications.slice(0, 6).map((n) => {
              const linkedRec = n.entity_type === 'ai_recommendation'
                ? items.find((r) => Number(r.id) === Number(n.entity_id))
                : null;
              return (
                <div
                  key={n.notification_id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--bg-muted)',
                    border: '1px solid var(--border-soft)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ fontSize: '13px', flex: '1 1 280px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{n.title}</span>
                      {linkedRec && <StatusBadge status={linkedRec.status} />}
                    </div>
                    <div style={{ color: 'var(--text-secondary)', marginTop: '4px' }}>{n.message}</div>
                    {linkedRec && (
                      <div style={{ color: 'var(--text-muted)', marginTop: '4px', fontSize: '12px' }}>
                        {linkedRec.agentNotes.monitoring} • {linkedRec.agentNotes.decision}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {linkedRec?.status === 'pending' && (
                      <>
                        <Button
                          variant="danger"
                          disabled={busyId === linkedRec.id}
                          style={{ padding: '6px 12px', fontSize: '12px' }}
                          onClick={() => handleDecision(linkedRec.id, 'reject', n.notification_id)}
                        >
                          <XCircle size={14} /> {lang === 'ar' ? 'رفض' : 'Reject'}
                        </Button>
                        <Button
                          variant="success"
                          disabled={busyId === linkedRec.id}
                          style={{ padding: '6px 12px', fontSize: '12px' }}
                          onClick={() => handleDecision(linkedRec.id, 'approve', n.notification_id)}
                        >
                          <CheckCircle2 size={14} /> {lang === 'ar' ? 'موافقة' : 'Approve'}
                        </Button>
                      </>
                    )}
                    <Button
                      variant="secondary"
                      style={{ padding: '6px 10px', fontSize: '12px' }}
                      onClick={() => markNotificationRead(n.notification_id).then(load).catch(() => {})}
                    >
                      {lang === 'ar' ? 'تجاهل' : 'Dismiss'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Branch Staff Custom Shortage Report Form */}
      {!isAdmin && showReportForm && (
        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
            {lang === 'ar' ? 'إرسال طلب نواقص للأدمن' : 'Send Branch Shortage Request to Admin'}
          </h3>
          <form onSubmit={handleReportShortage} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <select
              value={shortageForm.medicineId}
              onChange={(e) => setShortageForm((f) => ({ ...f, medicineId: e.target.value }))}
              className="field-input"
              required
            >
              {medicines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              required
              value={shortageForm.quantity}
              onChange={(e) => setShortageForm((f) => ({ ...f, quantity: Number(e.target.value) }))}
              placeholder={lang === 'ar' ? 'الكمية المطلوبة' : 'Needed Quantity'}
              className="field-input"
            />
            <input
              type="text"
              value={shortageForm.notes}
              onChange={(e) => setShortageForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder={lang === 'ar' ? 'سبب النقص أو ملاحظة للأدمن...' : 'Shortage note for Admin...'}
              className="field-input"
            />
            <Button type="submit" disabled={busyId === 'report'}>
              <Send size={14} /> {busyId === 'report' ? '...' : lang === 'ar' ? 'إرسال للأدمن' : 'Send to Admin'}
            </Button>
          </form>
        </Card>
      )}

      {!isAdmin && (
        <p style={{ margin: '0 0 14px', fontSize: '13px', color: 'var(--text-secondary)' }}>
          {lang === 'ar'
            ? 'تعرض هذه الصفحة توصيات الذكاء الاصطناعي الخاصة بفرعك فقط. اضغط "إرسال للأدمن" ليصل الطلب باسمك للأدمن للمراجعة والاعتماد.'
            : 'Showing AI recommendations for your branch. Click "Send to Admin" to escalate any shortage or recommendation under your name.'}
        </p>
      )}

      <AsyncState loading={loading} error={error} empty={!loading && filtered.length === 0} emptyMessage="No recommendations found.">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {filtered.map((rec) => (
            <Card key={rec.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '12px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700 }}>{rec.medicineName}</h3>
                    <StatusBadge status={rec.type} />
                    <StatusBadge status={rec.status} />
                  </div>
                  <p style={{ margin: '6px 0 0', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
                    {rec.suggestedQty} units from <strong style={{ color: 'var(--text-primary)' }}>{rec.fromBranchName}</strong> to{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>{rec.toBranchName}</strong>
                    {rec.batchNumber ? ` (Batch ${rec.batchNumber})` : ''}
                  </p>
                </div>

                <div style={{ textAlign: 'end', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                  <div>Avg demand: {rec.avgDailyDemand}/day</div>
                  <div>Cover: {rec.daysOfCover} days • {Math.round(rec.confidence * 100)}% match</div>
                </div>
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--bg-muted)',
                  border: '1px solid var(--border-soft)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  fontSize: '13px',
                  color: 'var(--text-secondary)',
                  marginBottom: rec.status === 'pending' ? '14px' : 0,
                }}
              >
                <div><strong style={{ color: 'var(--text-primary)' }}>Stock check:</strong> {rec.agentNotes.monitoring}</div>
                <div><strong style={{ color: 'var(--text-primary)' }}>Plan:</strong> {rec.agentNotes.decision}</div>
                <div><strong style={{ color: 'var(--text-primary)' }}>Validation:</strong> {rec.agentNotes.validation}</div>
              </div>

              {rec.status === 'pending' && isAdmin && (
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <Button
                    variant="danger"
                    disabled={busyId === rec.id}
                    onClick={() => handleDecision(rec.id, 'reject')}
                  >
                    <XCircle size={15} /> Reject
                  </Button>
                  <Button
                    variant="success"
                    disabled={busyId === rec.id}
                    onClick={() => handleDecision(rec.id, 'approve')}
                  >
                    <CheckCircle2 size={15} /> Approve
                  </Button>
                </div>
              )}

              {rec.status === 'pending' && !isAdmin && (
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <input
                    type="text"
                    value={noteById[rec.id] || ''}
                    onChange={(e) => setNoteById((prev) => ({ ...prev, [rec.id]: e.target.value }))}
                    placeholder={lang === 'ar' ? 'أضف ملاحظة للأدمن (اختياري)...' : 'Add note for Admin (optional)...'}
                    className="field-input"
                    style={{ flex: '1 1 220px', maxWidth: '340px' }}
                  />
                  <Button
                    disabled={busyId === rec.id || sentIds[rec.id]}
                    onClick={() => handleSendToAdmin(rec.id)}
                  >
                    <Send size={14} />{' '}
                    {sentIds[rec.id]
                      ? lang === 'ar'
                        ? 'تم الإرسال للأدمن ✓'
                        : 'Sent to Admin ✓'
                      : lang === 'ar'
                        ? 'إرسال للأدمن'
                        : 'Send to Admin'}
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      </AsyncState>
    </div>
  );
}
