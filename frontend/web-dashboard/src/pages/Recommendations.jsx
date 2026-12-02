import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { decideRecommendation, getRecommendations } from '../services/pharmacyApi';
import { canApprove, getUser } from '../services/authStore';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';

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
        title="Recommendations"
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
        <p style={{ margin: '0 0 14px', fontSize: '13px', color: 'var(--text-secondary)' }}>
          Read-only view: manager approval is required to execute suggestions.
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

                <div style={{ textAlign: 'right', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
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
                  marginBottom: rec.status === 'pending' && approver ? '14px' : 0,
                }}
              >
                <div><strong style={{ color: 'var(--text-primary)' }}>Stock check:</strong> {rec.agentNotes.monitoring}</div>
                <div><strong style={{ color: 'var(--text-primary)' }}>Plan:</strong> {rec.agentNotes.decision}</div>
                <div><strong style={{ color: 'var(--text-primary)' }}>Validation:</strong> {rec.agentNotes.validation}</div>
              </div>

              {rec.status === 'pending' && approver && (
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
            </Card>
          ))}
        </div>
      </AsyncState>
    </div>
  );
}
