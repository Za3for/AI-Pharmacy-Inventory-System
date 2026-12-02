import { useEffect, useState } from 'react';
import { Bot, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { decideRecommendation, getRecommendations } from '../services/pharmacyApi';
import { canApprove, getUser } from '../services/authStore';
import {
  AsyncState,
  Button,
  Card,
  PageHeader,
  StatusBadge,
} from '../components/ui';

export default function Recommendations() {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const user = getUser();
  const approver = canApprove(user);

  const load = () =>
    getRecommendations()
      .then((res) => setItems(res.items || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    load();
  }, []);

  const handleDecision = async (id, action) => {
    setBusyId(id);
    try {
      await decideRecommendation(id, action, user?.name);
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
        title="AI Recommendations"
        subtitle="Human-in-the-loop approval queue validated by the 3 read-only AI agents"
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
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

      {!approver && (
        <Card style={{ marginBottom: '16px', backgroundColor: '#fffbeb', borderColor: '#fde68a' }}>
          <p style={{ margin: 0, fontSize: '14px', color: '#92400e' }}>
            You are signed in as a Branch Employee (read-only). Branch Managers or Central Management approve/reject recommendations.
          </p>
        </Card>
      )}

      <AsyncState loading={loading} error={error} empty={!loading && filtered.length === 0} emptyMessage="No recommendations in this view.">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {filtered.map((rec) => (
            <Card key={rec.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <Bot size={20} color="#0ea5e9" />
                    <h3 style={{ margin: 0, fontSize: '18px', color: '#0f172a' }}>{rec.medicineName}</h3>
                    <StatusBadge status={rec.type} />
                    <StatusBadge status={rec.status} />
                  </div>
                  <p style={{ margin: '6px 0 0', fontSize: '14px', color: '#475569' }}>
                    Suggested action: <strong>{rec.suggestedQty} units</strong> from{' '}
                    <strong>{rec.fromBranchName}</strong> to <strong>{rec.toBranchName}</strong>
                    {rec.batchNumber ? ` (Batch ${rec.batchNumber})` : ''}
                  </p>
                </div>

                <div style={{ textAlign: 'right', fontSize: '13px', color: '#64748b' }}>
                  <div>Confidence: <strong style={{ color: '#0f172a' }}>{Math.round(rec.confidence * 100)}%</strong></div>
                  <div>Avg demand: {rec.avgDailyDemand}/day • Cover: {rec.daysOfCover} days</div>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '10px',
                  marginBottom: '14px',
                }}
              >
                <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#0369a1', marginBottom: '4px' }}>Agent 1 — Monitoring</div>
                  <div style={{ fontSize: '13px', color: '#334155' }}>{rec.agentNotes.monitoring}</div>
                </div>
                <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#7e22ce', marginBottom: '4px' }}>Agent 2 — Decision</div>
                  <div style={{ fontSize: '13px', color: '#334155' }}>{rec.agentNotes.decision}</div>
                </div>
                <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#15803d', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <ShieldCheck size={14} /> Agent 3 — Validation
                  </div>
                  <div style={{ fontSize: '13px', color: '#334155' }}>{rec.agentNotes.validation}</div>
                </div>
              </div>

              {rec.status === 'pending' && approver && (
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <Button
                    variant="danger"
                    disabled={busyId === rec.id}
                    onClick={() => handleDecision(rec.id, 'reject')}
                  >
                    <XCircle size={16} /> Reject
                  </Button>
                  <Button
                    variant="success"
                    disabled={busyId === rec.id}
                    onClick={() => handleDecision(rec.id, 'approve')}
                  >
                    <CheckCircle2 size={16} /> Approve & Execute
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
