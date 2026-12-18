import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ChevronDown, ChevronUp, ExternalLink, RefreshCw, Trash2 } from 'lucide-react';
import {
  clearAllNotifications,
  deleteNotification,
  getAlerts,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/pharmacyApi';
import { canManageAdmin } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';
import { formatDateTime } from '../utils/dateUtils';
import { resolveNotificationRoute } from '../utils/notificationUtils';

export default function Notifications() {
  const navigate = useNavigate();
  const { tr } = usePreferences();
  const isAdmin = canManageAdmin();
  const [notifications, setNotifications] = useState([]);
  const [alertsSummary, setAlertsSummary] = useState(null);
  const [showPeriodicReports, setShowPeriodicReports] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = () => {
    setLoading(true);
    setError('');
    Promise.all([
      getNotifications().catch(() => ({ items: [] })),
      getAlerts().catch(() => null),
    ])
      .then(([notifRes, alertsRes]) => {
        setNotifications(notifRes.items || []);
        setAlertsSummary(alertsRes?.summary || null);
        setLastUpdated(new Date());
      })
      .catch((err) => setError(err.message || 'Failed to load notifications'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      getNotifications().catch(() => ({ items: [] })),
      getAlerts().catch(() => null),
    ])
      .then(([notifRes, alertsRes]) => {
        if (!active) return;
        setError('');
        setNotifications(notifRes.items || []);
        setAlertsSummary(alertsRes?.summary || null);
        setLastUpdated(new Date());
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load notifications');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const onRealtime = () => load();
    window.addEventListener('realtime-event', onRealtime);
    return () => {
      active = false;
      window.removeEventListener('realtime-event', onRealtime);
    };
  }, []);

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const isPeriodicReport = (n) =>
    n.entity_type === 'ai_monitoring' || /periodic ai monitoring report/i.test(String(n.title || ''));
  const urgentNotifications = notifications.filter((n) => !isPeriodicReport(n));
  const periodicNotifications = notifications.filter(isPeriodicReport);
  const unreadPeriodicCount = periodicNotifications.filter((n) => !n.is_read).length;

  return (
    <div>
      <PageHeader
        title={tr('Notifications Center', 'مركز الإشعارات')}
        action={
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {lastUpdated && (
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                {tr('Updated:', 'آخر تحديث:')} {lastUpdated.toLocaleTimeString()}
              </span>
            )}
            {unreadCount > 0 && (
              <Button
                variant="secondary"
                onClick={() => markAllNotificationsRead().then(load).catch(() => {})}
              >
                <CheckCheck size={14} /> {tr('Mark All Read', 'تحديد الكل كمقروء')}
              </Button>
            )}
            {notifications.length > 0 && (
              <Button
                variant="danger"
                onClick={() => clearAllNotifications(false).then(load).catch((err) => setError(err.message || 'Failed to clear'))}
              >
                <Trash2 size={14} /> {tr('Clear All', 'مسح الكل')}
              </Button>
            )}
            <Button variant="secondary" onClick={load} disabled={loading}>
              <RefreshCw size={14} /> {tr('Refresh', 'تحديث')}
            </Button>
          </div>
        }
      />

      {alertsSummary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '16px' }}>
          <Card style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{tr('Unread Notifications', 'إشعارات غير مقروءة')}</div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#93a8ff', marginTop: '4px' }}>{unreadCount}</div>
          </Card>
          <Card style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{tr('Low Stock Alerts', 'تنبيهات نقص المخزون')}</div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#fbbf24', marginTop: '4px' }}>{alertsSummary.lowStockCount}</div>
          </Card>
          <Card style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{tr('Expiring / Expired', 'قريب الانتهاء / منتهي')}</div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#fb7185', marginTop: '4px' }}>
              {(alertsSummary.expiringCount || 0) + (alertsSummary.expiredCount || 0)}
            </div>
          </Card>
        </div>
      )}

      <AsyncState
        loading={loading}
        error={error}
        empty={!loading && notifications.length === 0}
        emptyMessage={tr(
          isAdmin ? 'No system notifications yet.' : 'No branch notifications yet.',
          'لا توجد إشعارات حالياً.',
        )}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {periodicNotifications.length > 0 && (
            <Card style={{ padding: '14px 18px', borderColor: 'rgba(139, 92, 246, 0.35)', background: 'rgba(139, 92, 246, 0.06)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '14px', color: 'var(--text-primary)' }}>
                      {tr(`Periodic AI Monitoring Reports (${periodicNotifications.length})`, `تقارير مراقبة الذكاء الاصطناعي الدورية (${periodicNotifications.length})`)}
                    </strong>
                    {unreadPeriodicCount > 0 && (
                      <StatusBadge status="pending" label={tr(`${unreadPeriodicCount} unread`, `${unreadPeriodicCount} غير مقروء`)} />
                    )}
                  </div>
                  <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {tr('Latest:', 'الأحدث:')} {periodicNotifications[0]?.message} ({formatDateTime(periodicNotifications[0]?.created_at)})
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <Button
                    variant="danger"
                    style={{ fontSize: '12px', padding: '6px 12px' }}
                    title={tr('Delete all periodic reports', 'مسح كل التقارير الدورية')}
                    onClick={() => clearAllNotifications(true).then(load).catch((err) => setError(err.message || 'Failed to clear reports'))}
                  >
                    <Trash2 size={14} /> {tr('Clear Reports', 'مسح التقارير')}
                  </Button>
                  <Button variant="secondary" style={{ fontSize: '12px', padding: '6px 12px' }} onClick={() => setShowPeriodicReports((v) => !v)}>
                    {showPeriodicReports ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    {showPeriodicReports ? tr('Collapse', 'إخفاء') : tr('Show All', 'عرض الكل')}
                  </Button>
                </div>
              </div>
              {showPeriodicReports && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border-soft)' }}>
                  {periodicNotifications.map((n) => (
                    <div key={n.notification_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '12.5px', padding: '8px 10px', borderRadius: '10px', background: 'var(--bg-muted)' }}>
                      <div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{n.message}</span>
                        <span style={{ color: 'var(--text-muted)', marginInlineStart: '8px', fontSize: '11.5px' }}>{formatDateTime(n.created_at)}</span>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        {!n.is_read && (
                          <Button variant="secondary" style={{ fontSize: '11.5px', padding: '4px 10px' }} onClick={() => markNotificationRead(n.notification_id).then(load).catch(() => {})}>
                            {tr('Mark Read', 'مقروء')}
                          </Button>
                        )}
                        <Button
                          variant="danger"
                          style={{ fontSize: '11.5px', padding: '4px 8px' }}
                          aria-label={tr('Delete notification', 'حذف الإشعار')}
                          title={tr('Delete notification', 'حذف الإشعار')}
                          onClick={() => deleteNotification(n.notification_id).then(load).catch(() => {})}
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {urgentNotifications.map((n) => (
            <Card
              key={n.notification_id}
              style={{
                padding: '14px 18px',
                borderColor: n.is_read ? undefined : 'rgba(59, 91, 255, 0.4)',
                background: n.is_read ? undefined : 'rgba(59, 91, 255, 0.06)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', flex: '1 1 260px' }}>
                  <span
                    style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '10px',
                      background: 'rgba(59, 91, 255, 0.14)',
                      color: '#93a8ff',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Bell size={16} />
                  </span>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '14px', color: 'var(--text-primary)' }}>{n.title}</strong>
                      <StatusBadge status={n.is_read ? 'completed' : 'pending'} label={n.is_read ? tr('Read', 'مقروء') : tr('New', 'جديد')} />
                    </div>
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>{n.message}</p>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                      {formatDateTime(n.created_at)}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <Button
                    variant="primary"
                    style={{ fontSize: '12px', padding: '6px 12px' }}
                    onClick={() => navigate(resolveNotificationRoute(n, isAdmin))}
                  >
                    <ExternalLink size={13} /> {tr('View', 'عرض')}
                  </Button>
                  {!n.is_read && (
                    <Button
                      variant="secondary"
                      style={{ fontSize: '12px', padding: '6px 12px' }}
                      onClick={() => markNotificationRead(n.notification_id).then(load).catch(() => {})}
                    >
                      {tr('Mark Read', 'تحديد كمقروء')}
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    style={{ fontSize: '12px', padding: '6px 10px' }}
                    title={tr('Delete notification', 'حذف الإشعار')}
                    onClick={() => deleteNotification(n.notification_id).then(load).catch((err) => setError(err.message || 'Failed to delete'))}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </AsyncState>
    </div>
  );
}
