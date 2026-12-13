import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Printer } from 'lucide-react';
import { getInventoryValuation, getReportsOverview } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader } from '../components/ui';
import { DonutChart, SalesChart } from '../components/Charts';
import { formatDateTime } from '../utils/dateUtils';

const PAGE_SIZE = 15;

function escapeCsvCell(val) {
  const raw = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadCsv(filename, headers, rows) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Reports() {
  const { tr } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAuditTab = searchParams.get('tab') === 'audit';
  const [data, setData] = useState(null);
  const [valuation, setValuation] = useState(null);
  const [chartMode, setChartMode] = useState('daily'); // 'daily' | 'medicine'
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [salesPage, setSalesPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      getReportsOverview(),
      getInventoryValuation().catch(() => null),
    ])
      .then(([overview, valRes]) => {
        setData(overview);
        setValuation(valRes);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const dateRangeInvalid = Boolean(fromDate && toDate && fromDate > toDate);

  const toLocalDateKey = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const inDateRange = (iso) => {
    if (!fromDate && !toDate) return true;
    if (dateRangeInvalid) return false;
    const d = toLocalDateKey(iso);
    if (!d) return false;
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  const filteredAuditLogs = useMemo(
    () => (data?.auditLogs || []).filter((l) => inDateRange(l.timestamp)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, fromDate, toDate, dateRangeInvalid],
  );
  const filteredSales = useMemo(
    () => (data?.recentSales || []).filter((s) => inDateRange(s.createdAt)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, fromDate, toDate, dateRangeInvalid],
  );

  const totalAuditPages = Math.max(1, Math.ceil(filteredAuditLogs.length / PAGE_SIZE));
  const safeAuditPage = Math.min(auditPage, totalAuditPages);
  const pagedAuditLogs = filteredAuditLogs.slice((safeAuditPage - 1) * PAGE_SIZE, safeAuditPage * PAGE_SIZE);

  const totalSalesPages = Math.max(1, Math.ceil(filteredSales.length / PAGE_SIZE));
  const safeSalesPage = Math.min(salesPage, totalSalesPages);
  const pagedSales = filteredSales.slice((safeSalesPage - 1) * PAGE_SIZE, safeSalesPage * PAGE_SIZE);

  const handleExportCsv = () => {
    if (isAuditTab) {
      downloadCsv(
        'audit-logs-report.csv',
        ['Event', 'Actor', 'Target', 'Timestamp'],
        filteredAuditLogs.map((l) => [l.action || '', l.actor || '', l.target || '', formatDateTime(l.timestamp)]),
      );
      return;
    }
    downloadCsv(
      'sales-report.csv',
      ['Medicine', 'Branch', 'Batch', 'Quantity', 'Unit Price (EGP)', 'Total (EGP)', 'Sold By', 'Date'],
      filteredSales.map((s) => [
        s.medicineName || '',
        s.branchName || '',
        s.batchNumber || '',
        Number(s.quantity || 0),
        Number(s.unitPrice || 0),
        Number(s.totalPrice || 0),
        s.soldBy || '',
        formatDateTime(s.createdAt),
      ]),
    );
  };

  const totalUnits = (data?.branchStock || []).reduce((s, b) => s + b.units, 0);
  const segments = (data?.branchStock || []).map((b) => ({
    label: b.branchName.split(' ')[0],
    value: b.units,
  }));

  const hasDateFilter = Boolean(fromDate || toDate);
  const filteredSalesByDay = useMemo(() => {
    if (!hasDateFilter) return data?.salesByDay || [];
    const map = new Map();
    for (const s of filteredSales) {
      const key = toLocalDateKey(s.createdAt) || 'Today';
      const entry = map.get(key) || { label: key, revenueEgp: 0, units: 0 };
      entry.revenueEgp += Number(s.totalPrice || 0);
      entry.units += Number(s.quantity || 0);
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [hasDateFilter, data, filteredSales]);

  const filteredSalesByMedicine = useMemo(() => {
    if (!hasDateFilter) return data?.salesByMedicine || [];
    const map = new Map();
    for (const s of filteredSales) {
      const key = s.medicineName || 'Medicine';
      const entry = map.get(key) || { label: key, revenueEgp: 0, units: 0 };
      entry.revenueEgp += Number(s.totalPrice || 0);
      entry.units += Number(s.quantity || 0);
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.revenueEgp - a.revenueEgp).slice(0, 6);
  }, [hasDateFilter, data, filteredSales]);

  const chartItems = chartMode === 'daily' ? filteredSalesByDay : filteredSalesByMedicine;

  return (
    <div>
      <PageHeader
        title={isAuditTab ? tr('Audit Logs', 'سجل التدقيق') : tr('Reports', 'التقارير')}
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant={!isAuditTab ? 'primary' : 'secondary'} onClick={() => setSearchParams({})}>
              {tr('Reports Overview', 'نظرة عامة للتقارير')}
            </Button>
            <Button variant={isAuditTab ? 'primary' : 'secondary'} onClick={() => setSearchParams({ tab: 'audit' })}>
              {tr('Audit Logs', 'سجل التدقيق')}
            </Button>
            <Button variant="secondary" onClick={handleExportCsv} disabled={loading || !data}>
              <Download size={14} /> {tr('Export CSV', 'تصدير CSV')}
            </Button>
            <Button variant="secondary" onClick={() => window.print()} disabled={loading || !data}>
              <Printer size={14} /> {tr('Print / PDF', 'طباعة / PDF')}
            </Button>
          </div>
        }
      />

      <Card style={{ marginBottom: '16px', padding: '12px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <label style={{ fontSize: '12.5px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            {tr('From:', 'من:')}
            <input
              type="date"
              value={fromDate}
              onChange={(e) => { setFromDate(e.target.value); setAuditPage(1); setSalesPage(1); }}
              className="field-input"
              style={{ width: 'auto', padding: '6px 10px' }}
            />
          </label>
          <label style={{ fontSize: '12.5px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            {tr('To:', 'إلى:')}
            <input
              type="date"
              value={toDate}
              onChange={(e) => { setToDate(e.target.value); setAuditPage(1); setSalesPage(1); }}
              className="field-input"
              style={{ width: 'auto', padding: '6px 10px' }}
            />
          </label>
          {(fromDate || toDate) && (
            <Button variant="secondary" style={{ padding: '6px 10px', fontSize: '12px' }} onClick={() => { setFromDate(''); setToDate(''); }}>
              {tr('Clear Dates', 'مسح التاريخ')}
            </Button>
          )}
          {dateRangeInvalid && (
            <span role="alert" style={{ fontSize: '12px', color: '#fb7185', fontWeight: 600 }}>
              {tr("'From' date cannot be after 'To' date.", 'تاريخ البداية لا يمكن أن يكون بعد تاريخ النهاية.')}
            </span>
          )}
        </div>
      </Card>

      <AsyncState loading={loading} error={error}>
        {isAuditTab ? (
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
                {tr('Activity & Audit Log', 'سجل النشاط والتدقيق')} ({filteredAuditLogs.length})
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                <Button variant="secondary" style={{ padding: '4px 10px', fontSize: '12px' }} disabled={safeAuditPage <= 1} onClick={() => setAuditPage((p) => Math.max(1, p - 1))}>
                  {tr('Prev', 'السابق')}
                </Button>
                <span>{safeAuditPage} / {totalAuditPages}</span>
                <Button variant="secondary" style={{ padding: '4px 10px', fontSize: '12px' }} disabled={safeAuditPage >= totalAuditPages} onClick={() => setAuditPage((p) => Math.min(totalAuditPages, p + 1))}>
                  {tr('Next', 'التالي')}
                </Button>
              </div>
            </div>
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
                  {pagedAuditLogs.length === 0 ? (
                    <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{tr('No audit logs in selected range.', 'لا توجد سجلات في هذا النطاق.')}</td></tr>
                  ) : (
                    pagedAuditLogs.map((log) => (
                      <tr key={log.id}>
                        <td style={{ fontWeight: 600, fontSize: '12px' }}>{log.action}</td>
                        <td>{log.actor}</td>
                        <td>{log.target}</td>
                        <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(log.timestamp)}</td>
                      </tr>
                    ))
                  )}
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

        {/* Inventory Valuation & Margin KPI Strip (Odoo Valuation Parity) */}
        {valuation?.summary && (
          <div style={{ marginBottom: '16px' }}>
            <div className="kpi-grid" style={{ marginBottom: '14px' }}>
              <Card style={{ padding: '16px 18px' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {tr('Inventory Cost Value', 'قيمة المخزون بالتكلفة')}
                </div>
                <div style={{ fontSize: '24px', fontWeight: 800, color: '#38bdf8', marginTop: '4px' }}>
                  EGP {Math.round(valuation.summary.total_cost_value || 0).toLocaleString()}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {tr('Based on batch purchase prices', 'محسوبة بسعر شراء التشغيلات')}
                </div>
              </Card>
              <Card style={{ padding: '16px 18px' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {tr('Retail Stock Value', 'القيمة البيعية للمخزون')}
                </div>
                <div style={{ fontSize: '24px', fontWeight: 800, color: '#34d399', marginTop: '4px' }}>
                  EGP {Math.round(valuation.summary.total_retail_value || 0).toLocaleString()}
                </div>
                <div style={{ fontSize: '11.5px', color: '#6ee7b7', marginTop: '4px' }}>
                  {tr(
                    `Potential Margin: ${valuation.summary.expected_margin_pct ?? 0}%`,
                    `هامش الربح المتوقع: ${valuation.summary.expected_margin_pct ?? 0}%`,
                  )}
                </div>
              </Card>
              <Card style={{ padding: '16px 18px' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {tr('30-Day Realized Gross Profit', 'صافي الربح المحقق (30 يوم)')}
                </div>
                <div style={{ fontSize: '24px', fontWeight: 800, color: '#a78bfa', marginTop: '4px' }}>
                  EGP {Math.round(valuation.summary.gross_profit_30d || 0).toLocaleString()}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {tr(
                    `Realized Margin: ${valuation.summary.gross_margin_pct_30d ?? 0}% (net of returns)`,
                    `هامش فعلي: ${valuation.summary.gross_margin_pct_30d ?? 0}% (بعد المرتجعات)`,
                  )}
                </div>
              </Card>
              <Card style={{ padding: '16px 18px' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {tr('Expiry Value at Risk (30d)', 'قيمة معرضة للانتهاء (30 يوم)')}
                </div>
                <div style={{ fontSize: '24px', fontWeight: 800, color: (valuation.summary.at_risk_cost_value || 0) > 0 ? '#fb7185' : '#34d399', marginTop: '4px' }}>
                  EGP {Math.round(valuation.summary.at_risk_cost_value || 0).toLocaleString()}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {tr(
                    `Expired: EGP ${Math.round(valuation.summary.expired_cost_value || 0).toLocaleString()}`,
                    `منتهي الصلاحية: EGP ${Math.round(valuation.summary.expired_cost_value || 0).toLocaleString()}`,
                  )}
                </div>
              </Card>
            </div>

            {Array.isArray(valuation.by_branch) && valuation.by_branch.length > 0 && (
              <Card style={{ marginBottom: '16px' }}>
                <h3 style={{ margin: '0 0 12px', fontSize: '15.5px', fontWeight: 700 }}>
                  {tr('Inventory Valuation by Branch', 'تقييم المخزون والربحية حسب الفرع')}
                </h3>
                <div className="table-scroll">
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>{tr('Branch', 'الفرع')}</th>
                        <th>{tr('Units', 'الوحدات')}</th>
                        <th>{tr('Cost Value', 'التكلفة')}</th>
                        <th>{tr('Retail Value', 'القيمة البيعية')}</th>
                        <th>{tr('Potential Profit', 'الربح المتوقع')}</th>
                        <th>{tr('Margin %', 'الهامش %')}</th>
                        <th>{tr('At-Risk Cost', 'قيمة معرضة للانتهاء')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {valuation.by_branch.map((b) => (
                        <tr key={b.branch_id}>
                          <td style={{ fontWeight: 700 }}>{b.branch_name}</td>
                          <td>{Number(b.total_units || 0).toLocaleString()}</td>
                          <td>EGP {Math.round(b.cost_value || 0).toLocaleString()}</td>
                          <td style={{ color: '#34d399', fontWeight: 700 }}>EGP {Math.round(b.retail_value || 0).toLocaleString()}</td>
                          <td style={{ color: '#a78bfa', fontWeight: 600 }}>EGP {Math.round(b.potential_profit || 0).toLocaleString()}</td>
                          <td>{b.margin_pct ?? 0}%</td>
                          <td style={{ color: (b.at_risk_cost_value || 0) > 0 ? '#fb7185' : 'var(--text-secondary)', fontWeight: (b.at_risk_cost_value || 0) > 0 ? 700 : 400 }}>
                            EGP {Math.round(b.at_risk_cost_value || 0).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{tr('Sales Details', 'تفاصيل المبيعات')} ({filteredSales.length})</h3>
            {filteredSales.length > PAGE_SIZE && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                <Button variant="secondary" style={{ padding: '4px 10px', fontSize: '12px' }} disabled={safeSalesPage <= 1} onClick={() => setSalesPage((p) => Math.max(1, p - 1))}>
                  {tr('Prev', 'السابق')}
                </Button>
                <span>{safeSalesPage} / {totalSalesPages}</span>
                <Button variant="secondary" style={{ padding: '4px 10px', fontSize: '12px' }} disabled={safeSalesPage >= totalSalesPages} onClick={() => setSalesPage((p) => Math.min(totalSalesPages, p + 1))}>
                  {tr('Next', 'التالي')}
                </Button>
              </div>
            )}
          </div>
          {!filteredSales.length ? (
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13.5px' }}>{tr('No sales recorded in this range.', 'لا توجد مبيعات مسجلة في هذا النطاق.')}</p>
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
                  {pagedSales.map((s) => (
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
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>{tr('Top Current Stock', 'أعلى المخزون الحالي')}</h3>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Medicine', 'الدواء')}</th>
                    <th>{tr('Avg Demand', 'متوسط الطلب')}</th>
                    <th>{tr('Current Stock', 'المخزون الحالي')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.demandByMedicine?.map((m) => (
                    <tr key={m.medicineId}>
                      <td style={{ fontWeight: 600 }}>{m.name}</td>
                      <td>{m.dailyDemand} / {tr('day', 'يوم')}</td>
                      <td>{m.currentStock} {m.currentStock === 1 ? tr('unit', 'وحدة') : tr('units', 'وحدات')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>{tr('Activity Log', 'سجل النشاط')}</h3>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Event', 'الحدث')}</th>
                    <th>{tr('Actor', 'المنفذ')}</th>
                    <th>{tr('Details', 'التفاصيل')}</th>
                    <th>{tr('Time', 'الوقت')}</th>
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
