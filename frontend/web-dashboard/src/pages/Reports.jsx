import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getReportsOverview } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader } from '../components/ui';
import { DonutChart, SalesChart } from '../components/Charts';
import { formatDateTime } from '../utils/dateUtils';

export default function Reports() {
  const { tr } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAuditTab = searchParams.get('tab') === 'audit';
  const [data, setData] = useState(null);
  const [chartMode, setChartMode] = useState('daily'); // 'daily' | 'medicine'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getReportsOverview()
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const totalUnits = (data?.branchStock || []).reduce((s, b) => s + b.units, 0);
  const segments = (data?.branchStock || []).map((b) => ({
    label: b.branchName.split(' ')[0],
    value: b.units,
  }));

  const chartItems = chartMode === 'daily' ? data?.salesByDay || [] : data?.salesByMedicine || [];

  return (
    <div>
      <PageHeader
        title={isAuditTab ? tr('Audit Logs', 'سجل التدقيق') : tr('Reports', 'التقارير')}
        actions={
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button variant={!isAuditTab ? 'primary' : 'secondary'} onClick={() => setSearchParams({})}>
              {tr('Reports Overview', 'نظرة عامة للتقارير')}
            </Button>
            <Button variant={isAuditTab ? 'primary' : 'secondary'} onClick={() => setSearchParams({ tab: 'audit' })}>
              {tr('Audit Logs', 'سجل التدقيق')}
            </Button>
          </div>
        }
      />

      <AsyncState loading={loading} error={error}>
        {isAuditTab ? (
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>{tr('Activity & Audit Log', 'سجل النشاط والتدقيق')}</h3>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Actor</th>
                    <th>Details</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.auditLogs || []).map((log) => (
                    <tr key={log.id}>
                      <td style={{ fontWeight: 600, fontSize: '12px' }}>{log.action}</td>
                      <td>{log.actor}</td>
                      <td>{log.target}</td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(log.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : (
          <>
        {/* Executive Narrative Summary for Admin Clarity */}
        {data && (
          <Card style={{ marginBottom: '16px', background: 'linear-gradient(135deg, rgba(56,189,248,0.08), rgba(139,92,246,0.08))', border: '1px solid rgba(56,189,248,0.22)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '15.5px', fontWeight: 800, color: '#f8fafc' }}>
              {tr('Executive Inventory & Sales Summary', 'ملخص تنفيذي للمخزون والمبيعات')}
            </h3>
            <div style={{ fontSize: '13px', color: '#cbd5e1', lineHeight: 1.6 }}>
              {tr(
                `Across ${(data.branchStock || []).length} active branch(es), total usable inventory is ${totalUnits.toLocaleString()} units. ${data.demandByMedicine?.[0] ? `Highest-demand medicine is ${data.demandByMedicine[0].name} (${data.demandByMedicine[0].dailyDemand}/day, ${data.demandByMedicine[0].currentStock} units in stock).` : ''} ${(data.recentSales || []).length} recent sales transactions are tracked below.`,
                `عبر ${(data.branchStock || []).length} فروع نشطة، يبلغ إجمالي المخزون المتاح ${totalUnits.toLocaleString()} وحدة. ${data.demandByMedicine?.[0] ? `أعلى دواء طلباً هو ${data.demandByMedicine[0].name} (${data.demandByMedicine[0].dailyDemand}/يوم، المتاح ${data.demandByMedicine[0].currentStock} وحدة).` : ''} يوجد ${(data.recentSales || []).length} عملية بيع مسجلة أدناه.`,
              )}
            </div>
          </Card>
        )}

        <div className="dashboard-charts-grid" style={{ marginTop: 0, marginBottom: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 10px', fontSize: '16px', fontWeight: 700 }}>{tr('Stock by Branch', 'المخزون حسب الفرع')}</h3>
            <DonutChart segments={segments} centerLabel={tr('Total', 'الإجمالي')} centerValue={totalUnits.toLocaleString()} />
          </Card>

          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{tr('Sales Revenue & Volume', 'إيرادات وحجم المبيعات')}</h3>
              <div style={{ display: 'flex', gap: '6px' }}>
                <Button
                  variant={chartMode === 'daily' ? 'primary' : 'secondary'}
                  style={{ padding: '5px 11px', fontSize: '12px' }}
                  onClick={() => setChartMode('daily')}
                >
                  {tr('Daily', 'يومي')}
                </Button>
                <Button
                  variant={chartMode === 'medicine' ? 'primary' : 'secondary'}
                  style={{ padding: '5px 11px', fontSize: '12px' }}
                  onClick={() => setChartMode('medicine')}
                >
                  {tr('By Medicine', 'حسب الدواء')}
                </Button>
              </div>
            </div>
            <SalesChart items={chartItems} emptyMessage={tr('No sales recorded yet.', 'لا توجد مبيعات مسجلة بعد.')} />
          </Card>
        </div>

        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>{tr('Sales Details', 'تفاصيل المبيعات')}</h3>
          {!data?.recentSales?.length ? (
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13.5px' }}>{tr('No sales recorded yet.', 'لا توجد مبيعات مسجلة بعد.')}</p>
          ) : (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Medicine', 'الدواء')}</th>
                    <th>{tr('Branch', 'الفرع')}</th>
                    <th>{tr('Batch', 'التشغيلة')}</th>
                    <th>{tr('Qty', 'الكمية')}</th>
                    <th>{tr('Unit Price', 'سعر الوحدة')}</th>
                    <th>{tr('Total Price', 'الإجمالي')}</th>
                    <th>{tr('Sold By', 'البائع')}</th>
                    <th>{tr('Time', 'الوقت')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentSales.slice(0, 15).map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 600 }}>{s.medicineName}</td>
                      <td>{s.branchName}</td>
                      <td>{s.batchNumber}</td>
                      <td>{s.quantity}</td>
                      <td>EGP {s.unitPrice.toLocaleString()}</td>
                      <td style={{ color: 'var(--forest)', fontWeight: 700 }}>EGP {s.totalPrice.toLocaleString()}</td>
                      <td>{s.soldBy}</td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(s.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Top Current Stock</h3>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Medicine</th>
                    <th>Avg Demand</th>
                    <th>Current Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.demandByMedicine?.map((m) => (
                    <tr key={m.medicineId}>
                      <td style={{ fontWeight: 600 }}>{m.name}</td>
                      <td>{m.dailyDemand} / day</td>
                      <td>{m.currentStock} units</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Activity Log</h3>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Actor</th>
                    <th>Details</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.auditLogs?.map((log) => (
                    <tr key={log.id}>
                      <td style={{ fontWeight: 600, fontSize: '12px' }}>{log.action}</td>
                      <td>{log.actor}</td>
                      <td>{log.target}</td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(log.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
          </>
        )}
      </AsyncState>
    </div>
  );
}
