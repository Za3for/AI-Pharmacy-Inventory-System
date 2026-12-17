import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileCheck2, RefreshCw, ShieldAlert, Truck } from 'lucide-react';
import {
  getDeliverySettlements,
  getEtaReceiptsQueue,
  getInsuranceClaimsAging,
  markInsuranceClaimPaid,
  retryEtaReceipt,
  settleDeliveryOrder,
} from '../services/pharmacyApi';
import { canApprove, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, StatusBadge } from './ui';
import { formatDateTime } from '../utils/dateUtils';

export default function M8CompliancePanel() {
  const { lang, tr } = usePreferences();
  const canMutateCompliance = canApprove(getUser());
  const [subTab, setSubTab] = useState('eta'); // 'eta' | 'delivery' | 'insurance'
  const [etaItems, setEtaItems] = useState([]);
  const [deliveryItems, setDeliveryItems] = useState([]);
  const [insuranceItems, setInsuranceItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fetchComplianceData = useCallback(async () => {
    const [etaRes, delRes, insRes] = await Promise.all([
      getEtaReceiptsQueue().catch(() => ({ items: [] })),
      getDeliverySettlements().catch(() => ({ items: [] })),
      canMutateCompliance ? getInsuranceClaimsAging().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
    ]);
    return {
      etaItems: etaRes.items || [],
      deliveryItems: delRes.items || [],
      insuranceItems: insRes.items || [],
    };
  }, [canMutateCompliance]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchComplianceData();
      setEtaItems(data.etaItems);
      setDeliveryItems(data.deliveryItems);
      setInsuranceItems(data.insuranceItems);
    } catch (err) {
      setError(err?.message || tr('Failed to load compliance monitors.', 'تعذر تحميل شاشات المتابعة.'));
    } finally {
      setLoading(false);
    }
  }, [fetchComplianceData, tr]);

  useEffect(() => {
    let active = true;
    fetchComplianceData()
      .then((data) => {
        if (!active) return;
        setError('');
        setEtaItems(data.etaItems);
        setDeliveryItems(data.deliveryItems);
        setInsuranceItems(data.insuranceItems);
      })
      .catch((err) => {
        if (active) setError(err?.message || tr('Failed to load compliance monitors.', 'تعذر تحميل شاشات المتابعة.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchComplianceData, tr]);

  const handleRetryEta = async (row) => {
    const id = row.id ?? row.queue_id;
    setBusyId(`eta-${id}`);
    setError('');
    setNotice('');
    try {
      await retryEtaReceipt(id);
      setNotice(tr(`Queued ETA e-Receipt #${id} for immediate retry.`, `تمت إعادة جدولة الإيصال الضريبي #${id}.`));
      await loadAll();
    } catch (err) {
      setError(err?.message || tr('ETA retry failed.', 'فشلت إعادة إرسال الإيصال الضريبي.'));
    } finally {
      setBusyId('');
    }
  };

  const handleSettleDelivery = async (row) => {
    const id = row.id ?? row.order_id ?? row.sale_id;
    setBusyId(`del-${id}`);
    setError('');
    setNotice('');
    try {
      await settleDeliveryOrder(id, { settled_amount: Number(row.cod_amount ?? row.total_amount ?? 0) });
      setNotice(tr(`Delivery custody #${id} marked as settled.`, `تمت تسوية عهدة الدليفري #${id}.`));
      await loadAll();
    } catch (err) {
      setError(err?.message || tr('Settlement failed.', 'فشلت تسوية عهدة الدليفري.'));
    } finally {
      setBusyId('');
    }
  };

  const handleCollectClaim = async (row) => {
    const id = row.id ?? row.claim_id;
    setBusyId(`ins-${id}`);
    setError('');
    setNotice('');
    try {
      await markInsuranceClaimPaid(id, { collected_amount: Number(row.claim_amount ?? 0) });
      setNotice(tr(`Insurance claim #${id} marked as collected.`, `تم تحصيل مطالبة التأمين #${id}.`));
      await loadAll();
    } catch (err) {
      setError(err?.message || tr('Collection update failed.', 'فشل تحديث تحصيل المطالبة.'));
    } finally {
      setBusyId('');
    }
  };

  const summary = useMemo(() => {
    const etaPending = etaItems.filter((i) => !['submitted', 'valid', 'completed'].includes(String(i.status || '').toLowerCase())).length;
    const deliveryOpen = deliveryItems
      .filter((d) => String(d.status || '').toLowerCase() !== 'settled')
      .reduce((s, d) => s + Number(d.cod_amount ?? d.total_amount ?? 0), 0);
    const insOverdue = insuranceItems
      .filter((c) => Number(c.aging_days ?? 0) > 30 && String(c.status || '').toLowerCase() !== 'collected')
      .reduce((s, c) => s + Number(c.claim_amount ?? 0), 0);
    return { etaPending, deliveryOpen, insOverdue };
  }, [etaItems, deliveryItems, insuranceItems]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
        <Card>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
            {tr('ETA Receipts Pending / Failed', 'إيصالات ضرائب معلقة / فاشلة')}
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', color: summary.etaPending > 0 ? '#fbbf24' : '#34d399' }}>
            {summary.etaPending}
          </div>
        </Card>
        <Card>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
            {tr('Unsettled Rider COD Custody', 'عهدة مناديب الدليفري المفتوحة')}
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', color: '#38bdf8' }}>
            EGP {summary.deliveryOpen.toLocaleString()}
          </div>
        </Card>
        {canMutateCompliance && (
          <Card>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
              {tr('Overdue Insurance Claims (>30d)', 'مطالبات تأمين متأخرة (>30 يوم)')}
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', color: summary.insOverdue > 0 ? '#fb7185' : '#34d399' }}>
              EGP {summary.insOverdue.toLocaleString()}
            </div>
          </Card>
        )}
      </div>

      {notice && (
        <Card style={{ borderColor: 'rgba(16,185,129,0.45)', background: 'rgba(16,185,129,0.08)' }}>
          <div role="status" style={{ color: '#6ee7b7', fontSize: '13px', fontWeight: 600 }}>{notice}</div>
        </Card>
      )}
      {error && (
        <Card style={{ borderColor: 'rgba(244,63,94,0.45)', background: 'rgba(244,63,94,0.08)' }}>
          <div role="alert" style={{ color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{error}</div>
        </Card>
      )}

      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant={subTab === 'eta' ? 'primary' : 'secondary'} onClick={() => setSubTab('eta')}>
              <FileCheck2 size={14} /> {tr('ETA e-Receipt Queue', 'طابور الإيصال الضريبي')} ({etaItems.length})
            </Button>
            <Button variant={subTab === 'delivery' ? 'primary' : 'secondary'} onClick={() => setSubTab('delivery')}>
              <Truck size={14} /> {tr('Delivery Custody', 'عهدة الدليفري')} ({deliveryItems.length})
            </Button>
            {canMutateCompliance && (
              <Button variant={subTab === 'insurance' ? 'primary' : 'secondary'} onClick={() => setSubTab('insurance')}>
                <ShieldAlert size={14} /> {tr('Insurance Claims Aging', 'أعمار مطالبات التأمين')} ({insuranceItems.length})
              </Button>
            )}
          </div>
          <Button variant="secondary" onClick={loadAll} disabled={loading}>
            <RefreshCw size={14} /> {tr('Refresh', 'تحديث')}
          </Button>
        </div>

        <AsyncState
          loading={loading}
          error=""
          empty={
            !loading &&
            ((subTab === 'eta' && etaItems.length === 0) ||
              (subTab === 'delivery' && deliveryItems.length === 0) ||
              (subTab === 'insurance' && insuranceItems.length === 0))
          }
          emptyMessage={
            subTab === 'eta'
              ? tr('No ETA e-Receipts in queue yet.', 'لا توجد إيصالات ضريبية في الطابور حالياً.')
              : subTab === 'delivery'
                ? tr('No delivery rider settlements pending.', 'لا توجد عهد مناديب دليفري مفتوحة حالياً.')
                : tr('No pending insurance claims found.', 'لا توجد مطالبات تأمين معلقة حالياً.')
          }
        >
          {subTab === 'eta' && (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Receipt / UUID', 'الإيصال / UUID')}</th>
                    <th>{tr('Type', 'النوع')}</th>
                    <th>{tr('Total', 'الإجمالي')}</th>
                    <th>{tr('Status', 'الحالة')}</th>
                    <th>{tr('Updated', 'التوقيت')}</th>
                    <th>{tr('Action', 'إجراء')}</th>
                  </tr>
                </thead>
                <tbody>
                  {etaItems.map((r) => {
                    const id = r.id ?? r.queue_id;
                    const statusLower = String(r.status || 'pending').toLowerCase();
                    const canRetry = canMutateCompliance && ['failed', 'pending'].includes(statusLower);
                    const isCreditNote =
                      String(r.receipt_type || '').toUpperCase() === 'CREDIT_NOTE' || Boolean(r.is_credit_note);
                    return (
                      <tr key={id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>#{r.sale_id || id}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                            {r.receipt_uuid || r.uuid || 'Pending UUID'}
                          </div>
                        </td>
                        <td>{isCreditNote ? tr('Credit Note', 'إشعار دائن') : tr('e-Receipt', 'إيصال بيع')}</td>
                        <td>EGP {Number(r.total_amount || 0).toFixed(2)}</td>
                        <td><StatusBadge status={r.status || 'pending'} /></td>
                        <td>{formatDateTime(r.updated_at || r.created_at, lang)}</td>
                        <td>
                          {canRetry ? (
                            <Button
                              variant="secondary"
                              style={{ padding: '4px 10px', fontSize: '12px' }}
                              disabled={busyId === `eta-${id}`}
                              onClick={() => handleRetryEta(r)}
                            >
                              {tr('Retry', 'إعادة إرسال')}
                            </Button>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {subTab === 'delivery' && (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Order #', 'الطلب #')}</th>
                    <th>{tr('Rider', 'المندوب')}</th>
                    <th>{tr('Branch', 'الفرع')}</th>
                    <th>{tr('COD Amount', 'مبلغ التحصيل')}</th>
                    <th>{tr('Status', 'الحالة')}</th>
                    <th>{tr('Action', 'تسوية')}</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveryItems.map((d) => {
                    const id = d.id ?? d.order_id ?? d.sale_id;
                    const settled = String(d.status || '').toLowerCase() === 'settled';
                    return (
                      <tr key={id}>
                        <td style={{ fontWeight: 700 }}>#{id}</td>
                        <td>{d.rider_name || tr('Delivery Rider', 'مندوب توصيل')}</td>
                        <td>{d.branch_name || '—'}</td>
                        <td style={{ fontWeight: 700 }}>EGP {Number(d.cod_amount ?? d.total_amount ?? 0).toFixed(2)}</td>
                        <td><StatusBadge status={d.status || 'pending'} /></td>
                        <td>
                          {!settled && canMutateCompliance ? (
                            <Button
                              variant="secondary"
                              style={{ padding: '4px 10px', fontSize: '12px' }}
                              disabled={busyId === `del-${id}`}
                              onClick={() => handleSettleDelivery(d)}
                            >
                              <CheckCircle2 size={13} /> {tr('Settle Custody', 'تسوية العهدة')}
                            </Button>
                          ) : settled ? (
                            tr('Settled', 'تمت التسوية')
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {subTab === 'insurance' && (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Claim #', 'المطالبة #')}</th>
                    <th>{tr('Insurer', 'شركة التأمين')}</th>
                    <th>{tr('Patient Co-Pay', 'تحمل المريض')}</th>
                    <th>{tr('Claim Due', 'مستحق الشركة')}</th>
                    <th>{tr('Aging', 'العمر (أيام)')}</th>
                    <th>{tr('Status', 'الحالة')}</th>
                    <th>{tr('Action', 'تحصيل')}</th>
                  </tr>
                </thead>
                <tbody>
                  {insuranceItems.map((c) => {
                    const id = c.id ?? c.claim_id;
                    const aging = Number(c.aging_days ?? 0);
                    const collected = String(c.status || '').toLowerCase() === 'collected';
                    return (
                      <tr key={id} style={aging > 60 && !collected ? { background: 'rgba(244,63,94,0.1)' } : undefined}>
                        <td style={{ fontWeight: 700 }}>#{id}</td>
                        <td>{c.insurer_name || '—'}</td>
                        <td>EGP {Number(c.copay_amount || 0).toFixed(2)}</td>
                        <td style={{ fontWeight: 700 }}>EGP {Number(c.claim_amount || 0).toFixed(2)}</td>
                        <td style={{ fontWeight: 700, color: aging > 30 ? '#fb7185' : 'var(--text-primary)' }}>
                          {aging}d
                        </td>
                        <td><StatusBadge status={c.status || 'pending'} /></td>
                        <td>
                          {!collected && canMutateCompliance ? (
                            <Button
                              variant="secondary"
                              style={{ padding: '4px 10px', fontSize: '12px' }}
                              disabled={busyId === `ins-${id}`}
                              onClick={() => handleCollectClaim(c)}
                            >
                              <CheckCircle2 size={13} /> {tr('Mark Collected', 'تم التحصيل')}
                            </Button>
                          ) : collected ? (
                            tr('Collected', 'محصّلة')
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </AsyncState>
      </Card>
    </div>
  );
}
