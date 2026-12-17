import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, Download, Printer, TrendingUp } from 'lucide-react';
import { getAiRoiReport, getBranchPnl, getInventoryValuation, getReportsOverview } from '../services/pharmacyApi';
import { canApprove, canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';
import { DonutChart, SalesChart } from '../components/Charts';
import PilotKpisPanel from '../components/PilotKpisPanel';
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
  const isAdmin = canManageAdmin(getUser());
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'overview';
  const isAuditTab = activeTab === 'audit' && isAdmin;
  const isPnlTab = activeTab === 'pnl' && isAdmin;
  const canViewFinancials = canApprove(getUser());
  const isPilotTab = activeTab === 'pilot' && canViewFinancials;
  const roiReqSeqRef = useRef(0);
  const [data, setData] = useState(null);
  const [valuation, setValuation] = useState(null);
  const [aiRoi, setAiRoi] = useState(null);
  const [roiDays, setRoiDays] = useState(30);
  const [roiAiOnly, setRoiAiOnly] = useState(false);
  const [roiLoading, setRoiLoading] = useState(false);
  const [roiError, setRoiError] = useState('');
  const [pnlRows, setPnlRows] = useState([]);
  const [pnlLoading, setPnlLoading] = useState(false);
  const [pnlError, setPnlError] = useState('');
  const [chartMode, setChartMode] = useState('daily'); // 'daily' | 'medicine'
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [salesPage, setSalesPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    Promise.all([
      getReportsOverview(),
      canViewFinancials ? getInventoryValuation().catch(() => null) : Promise.resolve(null),
      canViewFinancials ? getAiRoiReport({ days: 30, aiOnly: false }).catch(() => null) : Promise.resolve(null),
    ])
      .then(([overview, valRes, roiRes]) => {
        if (!mounted) return;
        setData(overview);
        setValuation(valRes);
        setAiRoi(roiRes);
      })
      .catch((err) => {
        if (mounted) setError(err.message);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [canViewFinancials]);

  const handleRoiFilterChange = async (nextDays, nextAiOnly) => {
    const seq = ++roiReqSeqRef.current;
    setRoiLoading(true);
    setRoiError('');
    try {
      const roiRes = await getAiRoiReport({ days: nextDays, aiOnly: nextAiOnly });
      if (seq !== roiReqSeqRef.current) return;
      setAiRoi(roiRes);
      setRoiDays(nextDays);
      setRoiAiOnly(nextAiOnly);
    } catch (err) {
      if (seq !== roiReqSeqRef.current) return;
      setRoiError(err.message || tr('Failed to refresh AI ROI report.', 'فشل تحديث تقرير العائد المالي.'));
    } finally {
      if (seq === roiReqSeqRef.current) {
        setRoiLoading(false);
      }
    }
  };

  const dateRangeInvalid = Boolean(fromDate && toDate && fromDate > toDate);

  const pnlFetchKey = isPnlTab && !dateRangeInvalid ? `${fromDate}|${toDate}` : '';
  const [prevPnlFetchKey, setPrevPnlFetchKey] = useState('');
  if (pnlFetchKey && prevPnlFetchKey !== pnlFetchKey) {
    setPrevPnlFetchKey(pnlFetchKey);
    setPnlLoading(true);
    setPnlError('');
  }

  useEffect(() => {
    if (!isPnlTab || dateRangeInvalid) return undefined;
    let active = true;
    getBranchPnl({ fromDate, toDate })
      .then((res) => {
        if (!active) return;
        setPnlError('');
        setPnlRows(res.items || []);
      })
      .catch((err) => {
        if (!active) return;
        setPnlError(err?.message || tr('Failed to load Branch P&L report.', 'فشل تحميل تقرير أرباح وخسائر الفروع.'));
      })
      .finally(() => {
        if (active) setPnlLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isPnlTab, fromDate, toDate, dateRangeInvalid, tr]);

  const pnlTotals = useMemo(() => {
    return pnlRows.reduce(
      (acc, r) => ({
        revenue: acc.revenue + Number(r.revenue || 0),
        cogs: acc.cogs + Number(r.cogs || 0),
        scrapLoss: acc.scrapLoss + Number(r.scrapLoss || 0),
        opex: acc.opex + Number(r.opex || 0),
        netProfit: acc.netProfit + Number(r.netProfit || 0),
        bleedingCount: acc.bleedingCount + (r.isBleeding ? 1 : 0),
      }),
      { revenue: 0, cogs: 0, scrapLoss: 0, opex: 0, netProfit: 0, bleedingCount: 0 },
    );
  }, [pnlRows]);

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
    if (isPnlTab) {
      downloadCsv(
        'branch-pnl-report.csv',
        ['Branch', 'Revenue (EGP)', 'COGS (EGP)', 'Gross Profit (EGP)', 'Scrap / Expiry Loss (EGP)', 'OPEX (EGP)', 'Net Profit (EGP)', 'Margin %', 'Status'],
        pnlRows.map((r) => [
          r.branchName,
          r.revenue,
          r.cogs,
          r.grossProfit,
          r.scrapLoss,
          r.opex,
          r.netProfit,
          `${r.marginPct}%`,
          r.isBleeding ? 'Bleeding' : 'Profitable',
        ]),
      );
      return;
    }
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
        title={
          isAuditTab
            ? tr('Audit Logs', 'سجل التدقيق')
            : isPnlTab
              ? tr('Branch P&L Comparison', 'مقارنة أرباح وخسائر الفروع')
              : isPilotTab
                ? tr('Pilot Baseline & AI KPIs', 'مؤشرات الـ Pilot والذكاء الاصطناعي')
                : tr('Reports', 'التقارير')
        }
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant={!isAuditTab && !isPnlTab && !isPilotTab ? 'primary' : 'secondary'} onClick={() => setSearchParams({})}>
              {tr('Reports Overview', 'نظرة عامة للتقارير')}
            </Button>
            {canViewFinancials && (
              <Button variant={isPilotTab ? 'primary' : 'secondary'} onClick={() => setSearchParams({ tab: 'pilot' })}>
                <Activity size={14} /> {tr('Pilot KPIs', 'مؤشرات الـ Pilot')}
              </Button>
            )}
            {isAdmin && (
              <Button variant={isPnlTab ? 'primary' : 'secondary'} onClick={() => setSearchParams({ tab: 'pnl' })}>
                <TrendingUp size={14} /> {tr('Branch P&L', 'أرباح وخسائر الفروع')}
              </Button>
            )}
            {isAdmin && (
              <Button variant={isAuditTab ? 'primary' : 'secondary'} onClick={() => setSearchParams({ tab: 'audit' })}>
                {tr('Audit Logs', 'سجل التدقيق')}
              </Button>
            )}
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
        {isPilotTab ? (
          <PilotKpisPanel />
        ) : isPnlTab ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px' }}>
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>{tr('Total Revenue', 'إجمالي المبيعات')}</div>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px' }}>EGP {pnlTotals.revenue.toLocaleString()}</div>
              </Card>
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>{tr('Scrap / Expiry Loss (Isolated)', 'خسائر الإكسباير والهالك (منفصلة)')}</div>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: '#fbbf24' }}>EGP {pnlTotals.scrapLoss.toLocaleString()}</div>
              </Card>
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>{tr('Total OPEX', 'المصاريف التشغيلية (OPEX)')}</div>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px' }}>EGP {pnlTotals.opex.toLocaleString()}</div>
              </Card>
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>{tr('Net Profit', 'صافي الربح')}</div>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: pnlTotals.netProfit < 0 ? '#fb7185' : '#34d399' }}>
                  EGP {pnlTotals.netProfit.toLocaleString()}
                </div>
              </Card>
              <Card style={{ borderColor: pnlTotals.bleedingCount > 0 ? 'rgba(244,63,94,0.45)' : undefined }}>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>{tr('Bleeding Branches', 'فروع نازفة (خاسرة)')}</div>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: pnlTotals.bleedingCount > 0 ? '#fb7185' : '#34d399' }}>
                  {pnlTotals.bleedingCount}
                </div>
              </Card>
            </div>

            {pnlRows.length > 0 && (
              <Card>
                <h3 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 700 }}>
                  {tr('Net Profit Visual Comparison by Branch', 'مقارنة مرئية لصافي ربح كل فرع')}
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {(() => {
                    const maxAbs = Math.max(1, ...pnlRows.map((r) => Math.abs(r.netProfit)));
                    return pnlRows.map((r) => {
                      const pct = Math.min(100, Math.round((Math.abs(r.netProfit) / maxAbs) * 100));
                      return (
                        <div key={r.branchId} style={{ display: 'grid', gridTemplateColumns: '160px 1fr 120px', gap: '12px', alignItems: 'center' }}>
                          <span style={{ fontSize: '13px', fontWeight: 700, color: r.isBleeding ? '#fda4af' : 'var(--text-primary)' }}>
                            {r.branchName}
                          </span>
                          <div style={{ height: '10px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                borderRadius: '999px',
                                background: r.isBleeding ? '#f43f5e' : '#10b981',
                              }}
                            />
                          </div>
                          <span style={{ fontSize: '12.5px', fontWeight: 800, textAlign: 'end', color: r.isBleeding ? '#fb7185' : '#34d399' }}>
                            EGP {r.netProfit.toLocaleString()}
                          </span>
                        </div>
                      );
                    });
                  })()}
                </div>
              </Card>
            )}

            <Card>
              <AsyncState loading={pnlLoading} error={pnlError} empty={!pnlLoading && !pnlError && pnlRows.length === 0} emptyMessage={tr('No branch P&L data yet.', 'لا توجد بيانات أرباح وخسائر للفروع.')}>
                <div className="table-scroll">
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>{tr('Branch', 'الفرع')}</th>
                        <th>{tr('Revenue', 'المبيعات')}</th>
                        <th>{tr('COGS', 'تكلفة المبيعات')}</th>
                        <th>{tr('Gross Profit', 'مجمل الربح')}</th>
                        <th>{tr('Scrap / Expiry Loss', 'خسائر الإكسباير')}</th>
                        <th>{tr('OPEX', 'المصاريف التشغيلية')}</th>
                        <th>{tr('Net Profit', 'صافي الربح')}</th>
                        <th>{tr('Margin %', 'الهامش %')}</th>
                        <th>{tr('Status', 'الحالة')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pnlRows.map((r) => (
                        <tr
                          key={r.branchId}
                          style={r.isBleeding ? { background: 'rgba(244, 63, 94, 0.12)' } : undefined}
                        >
                          <td style={{ fontWeight: 700, color: r.isBleeding ? '#fda4af' : 'var(--text-primary)' }}>
                            {r.branchName}
                          </td>
                          <td>EGP {r.revenue.toLocaleString()}</td>
                          <td>EGP {r.cogs.toLocaleString()}</td>
                          <td>EGP {r.grossProfit.toLocaleString()}</td>
                          <td style={{ color: r.scrapLoss > 0 ? '#fbbf24' : 'var(--text-muted)', fontWeight: 700 }}>
                            EGP {r.scrapLoss.toLocaleString()}
                          </td>
                          <td>EGP {r.opex.toLocaleString()}</td>
                          <td style={{ fontWeight: 800, color: r.isBleeding ? '#fb7185' : '#34d399' }}>
                            EGP {r.netProfit.toLocaleString()}
                          </td>
                          <td style={{ fontWeight: 700, color: r.isBleeding ? '#fb7185' : '#34d399' }}>
                            {r.marginPct}%
                          </td>
                          <td>
                            {r.isBleeding ? (
                              <StatusBadge status="rejected" label={tr('Bleeding', 'فرع نازف')} />
                            ) : (
                              <StatusBadge status="completed" label={tr('Profitable', 'رابح')} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </AsyncState>
            </Card>
          </div>
        ) : isAuditTab ? (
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
                    <th>{tr('Event', 'الحدث')}</th>
                    <th>{tr('Actor', 'المستخدم')}</th>
                    <th>{tr('Details', 'التفاصيل')}</th>
                    <th>{tr('Time', 'الوقت')}</th>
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
          <Card style={{ marginBottom: '16px', borderInlineStart: '3px solid var(--forest)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '15.5px', fontWeight: 800, color: 'var(--text-primary)' }}>
              {tr('Executive Inventory & Sales Summary', 'ملخص تنفيذي للمخزون والمبيعات')}
            </h3>
            <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              {tr(
                `Across ${(data.branchStock || []).length} active branch(es), total usable inventory is ${totalUnits.toLocaleString()} units. ${data.demandByMedicine?.[0] ? `Highest-demand medicine is ${data.demandByMedicine[0].name} (${data.demandByMedicine[0].dailyDemand}/day, ${data.demandByMedicine[0].currentStock} units in stock).` : ''} ${filteredSales.length} sales transaction(s) match the selected range.`,
                `عبر ${(data.branchStock || []).length} فروع نشطة، يبلغ إجمالي المخزون المتاح ${totalUnits.toLocaleString()} وحدة. ${data.demandByMedicine?.[0] ? `أعلى دواء طلباً هو ${data.demandByMedicine[0].name} (${data.demandByMedicine[0].dailyDemand}/يوم، المتاح ${data.demandByMedicine[0].currentStock} وحدة).` : ''} يوجد ${filteredSales.length} عملية بيع مطابقة للنطاق المختار.`,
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
                  {tr('Based on batch purchase prices', 'محسوبة بسعر شراء الدفعات')}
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

        {/* Honest Anti-Double-Counting AI & Transfer ROI Card */}
        {aiRoi && (
          <Card style={{ marginBottom: '16px', borderInlineStart: '3px solid #10b981' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 800 }}>
                  {tr('Realized Financial Impact & AI ROI (No Double-Counting)', 'العائد المالي الفعلي للذكاء الاصطناعي والتحويلات (بدون احتساب مزدوج)')}
                </h3>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                  {tr(
                    `Last ${aiRoi.window_days} days · ${aiRoi.completed_transfer_items_analyzed ?? 0} completed transfer item(s) (${aiRoi.ai_recommended_transfer_items ?? 0} AI-recommended) · Near-expiry threshold: ${aiRoi.near_expiry_threshold_days ?? 30}d`,
                    `آخر ${aiRoi.window_days} يوم · ${aiRoi.completed_transfer_items_analyzed ?? 0} بند تحويل مكتمل (${aiRoi.ai_recommended_transfer_items ?? 0} بتوصية AI) · حد قرب الصلاحية: ${aiRoi.near_expiry_threshold_days ?? 30} يوم`,
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <Button
                  variant={roiDays === 30 ? 'primary' : 'secondary'}
                  style={{ padding: '5px 10px', fontSize: '12px' }}
                  disabled={roiLoading}
                  onClick={() => handleRoiFilterChange(30, roiAiOnly)}
                >
                  {tr('30d', '30 يوم')}
                </Button>
                <Button
                  variant={roiDays === 90 ? 'primary' : 'secondary'}
                  style={{ padding: '5px 10px', fontSize: '12px' }}
                  disabled={roiLoading}
                  onClick={() => handleRoiFilterChange(90, roiAiOnly)}
                >
                  {tr('90d', '90 يوم')}
                </Button>
                <Button
                  variant={!roiAiOnly ? 'primary' : 'secondary'}
                  style={{ padding: '5px 10px', fontSize: '12px' }}
                  disabled={roiLoading}
                  onClick={() => handleRoiFilterChange(roiDays, false)}
                >
                  {tr('All Transfers', 'كل التحويلات')}
                </Button>
                <Button
                  variant={roiAiOnly ? 'primary' : 'secondary'}
                  style={{ padding: '5px 10px', fontSize: '12px' }}
                  disabled={roiLoading}
                  onClick={() => handleRoiFilterChange(roiDays, true)}
                >
                  {tr('AI Only', 'توصيات AI فقط')}
                </Button>
              </div>
            </div>

            {roiError && (
              <div role="alert" style={{ marginBottom: '10px', fontSize: '12.5px', color: '#fb7185', fontWeight: 600 }}>
                {roiError}
              </div>
            )}

            <div className="kpi-grid" style={{ marginBottom: '12px', opacity: roiLoading ? 0.6 : 1 }}>
              <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.22)' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {tr('Total Realized P&L Impact', 'إجمالي الأثر الربحي المحقق (P&L)')}
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
                  EGP {Math.round(aiRoi.total_realized_pnl_impact_egp || 0).toLocaleString()}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {tr('Expiry Salvage + Replenishment Margin only', 'إنقاذ الصلاحية + هامش التعويض فقط')}
                </div>
              </div>

              <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'rgba(56,189,248,0.08)', border: '1px solid rgba(56,189,248,0.22)' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {tr('Realized Expiry Salvage (Term A)', 'قيمة منقذة من الهالك فعلياً')}
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#38bdf8', marginTop: '4px' }}>
                  EGP {Math.round(aiRoi.realized_expiry_salvage_egp || 0).toLocaleString()}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {tr(
                    `${Number(aiRoi.salvaged_near_expiry_units_sold || 0).toLocaleString()} near-expiry units actually sold`,
                    `${Number(aiRoi.salvaged_near_expiry_units_sold || 0).toLocaleString()} وحدة قريبة الانتهاء اتباعت فعلياً`,
                  )}
                </div>
              </div>

              <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'rgba(167,139,250,0.08)', border: '1px solid rgba(167,139,250,0.22)' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {tr('Replenishment Margin (Term C)', 'هامش ربح تعويض النواقص')}
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#a78bfa', marginTop: '4px' }}>
                  EGP {Math.round(aiRoi.realized_stockout_margin_egp || 0).toLocaleString()}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {tr(
                    `${Number(aiRoi.regular_replenishment_units_sold || 0).toLocaleString()} non-near-expiry units sold`,
                    `${Number(aiRoi.regular_replenishment_units_sold || 0).toLocaleString()} وحدة عادية اتباعت بعد التحويل`,
                  )}
                </div>
              </div>

              <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.22)' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {tr('Working Capital Freed (Cashflow)', 'سيولة محررة — مؤشر كاش منفصل')}
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#f59e0b', marginTop: '4px' }}>
                  EGP {Math.round(aiRoi.working_capital_freed_egp || 0).toLocaleString()}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {tr(
                    `Cashflow only (not added to P&L) · Current expired cost: EGP ${Math.round(aiRoi.expired_writeoff_cost_egp || 0).toLocaleString()}`,
                    `لا تُجمع مع أرباح P&L · تكلفة المنتهي حالياً: EGP ${Math.round(aiRoi.expired_writeoff_cost_egp || 0).toLocaleString()}`,
                  )}
                </div>
              </div>
            </div>

            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              {tr(
                'Methodology: Near-expiry batches sold before expiry are counted ONLY under Expiry Salvage (at purchase cost). Non-near-expiry transferred units sold are counted ONLY under Replenishment Margin (gross margin). Working Capital Freed is reported separately as cashflow so no unit is ever double-counted.',
                'منهجية الحساب الصادق: الدفعات القريبة من الانتهاء تُحسب فقط في "قيمة منقذة من الهالك" عند بيعها الفعلي بسعر التكلفة، والدفعات العادية تُحسب فقط في "هامش ربح تعويض النواقص"، وتُعرض "السيولة المحررة" بشكل منفصل لمنع أي احتساب مزدوج.',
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
                    <th>{tr('Batch', 'الدفعة')}</th>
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
                  {filteredAuditLogs.slice(0, 15).map((log) => (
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
