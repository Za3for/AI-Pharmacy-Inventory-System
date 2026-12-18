import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bell,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Plus,
  Send,
  ShieldCheck,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import {
  decideRecommendation,
  getMedicines,
  getNotifications,
  getRecommendations,
  markNotificationRead,
  reportBranchShortage,
  sendRecommendationToAdmin,
} from '../services/pharmacyApi';
import { canApprove, canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatusBadge } from '../components/ui';
import { formatDateTime } from '../utils/dateUtils';
import { resolveNotificationRoute } from '../utils/notificationUtils';

function parseRecommendationDetails(rec) {
  const reason = String(rec.reason || '');
  const targetMatch = reason.match(/Target\s+(\d+(?:\.\d+)?)\s+units/i) || reason.match(/minimum\s*\((\d+(?:\.\d+)?)\)/i);
  const currentMatch = reason.match(/vs\s+(\d+(?:\.\d+)?)\s+on\s+hand/i) || reason.match(/stock\s*\((\d+(?:\.\d+)?)\)/i);
  const sourceHoldsMatch = reason.match(/holds\s+(\d+(?:\.\d+)?)\s+(?:usable\s+)?units/i);
  const safeExcessMatch = reason.match(/safe\s+transferable\s+excess:\s*(\d+(?:\.\d+)?)/i);

  const currentStock =
    rec.currentStockSnapshot != null
      ? Number(rec.currentStockSnapshot)
      : currentMatch
        ? Number(currentMatch[1])
        : null;
  const targetStock = targetMatch ? Number(targetMatch[1]) : null;
  const sourceCurrentStock = sourceHoldsMatch ? Number(sourceHoldsMatch[1]) : null;
  const safeTransferableExcess = safeExcessMatch ? Number(safeExcessMatch[1]) : null;
  const projectedAfter = currentStock != null ? currentStock + Number(rec.suggestedQty || 0) : null;

  return {
    currentStock,
    targetStock,
    sourceCurrentStock,
    safeTransferableExcess,
    projectedAfter,
  };
}

function localizeRejectReason(text, tr) {
  const raw = String(text || '');
  const map = [
    ['كمية زيادة', tr('Excess quantity', 'كمية زيادة')],
    ['Excess quantity', tr('Excess quantity', 'كمية زيادة')],
    ['موسم انتهى', tr('Season ended', 'موسم انتهى')],
    ['Season ended', tr('Season ended', 'موسم انتهى')],
    ['دكتور قفل عيادته', tr('Doctor closed clinic', 'دكتور قفل عيادته')],
    ['Doctor closed clinic', tr('Doctor closed clinic', 'دكتور قفل عيادته')],
    ['سبب آخر', tr('Other reason', 'سبب آخر')],
    ['Other reason', tr('Other reason', 'سبب آخر')],
  ];
  return raw.replace(/\[REJECT_REASON:\s*([^\]]+)\]/gi, (_, val) => {
    const trimmed = val.trim();
    const hit = map.find(([k]) => k.toLowerCase() === trimmed.toLowerCase());
    return `[REJECT_REASON: ${hit ? hit[1] : trimmed}]`;
  });
}

function RecommendationBreakdown({ rec, tr, compact = false }) {
  const details = parseRecommendationDetails(rec);
  const hasDemand = rec.avgDailyDemand > 0;
  const gapQty =
    details.targetStock != null && details.currentStock != null
      ? Math.max(0, details.targetStock - details.currentStock)
      : rec.suggestedQty;
  const isTransfer = rec.type === 'transfer';

  return (
    <div style={{ marginTop: compact ? '10px' : 0 }}>
      {/* Before -> After KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: '8px',
          marginBottom: '10px',
        }}
      >
        <div style={{ padding: '9px 11px', borderRadius: '10px', backgroundColor: '#1f1f23', border: '1px solid var(--border-soft)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{tr('Current Stock (Destination)', 'المخزون الحالي (الفرع الطالب)')}</div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#f87171', marginTop: '2px' }}>
            {details.currentStock != null ? `${details.currentStock} ${tr('units', 'وحدة')}` : tr('N/A', 'غير متاح')}
          </div>
        </div>
        <div style={{ padding: '9px 11px', borderRadius: '10px', backgroundColor: '#1f1f23', border: '1px solid var(--border-soft)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{tr('Target / Required Stock', 'المخزون المستهدف المطلوب')}</div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
            {details.targetStock != null ? `${details.targetStock} ${tr('units', 'وحدة')}` : tr('Safety Threshold', 'حد الأمان')}
          </div>
        </div>
        <div style={{ padding: '9px 11px', borderRadius: '10px', backgroundColor: '#1f1f23', border: '1px solid var(--border-soft)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{tr('Recommended Quantity', 'الكمية المقترحة')}</div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#3b5bff', marginTop: '2px' }}>
            +{rec.suggestedQty} {tr('units', 'وحدة')}
          </div>
        </div>
        <div style={{ padding: '9px 11px', borderRadius: '10px', backgroundColor: '#1f1f23', border: '1px solid var(--border-soft)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{tr('Projected Stock After Approval', 'المخزون المتوقع بعد الموافقة')}</div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#34d399', marginTop: '2px' }}>
            {details.projectedAfter != null
              ? `${details.currentStock} → ${details.projectedAfter} ${tr('units', 'وحدة')}`
              : `+${rec.suggestedQty} ${tr('units', 'وحدة')}`}
          </div>
        </div>
      </div>

      {/* 4-Part Detailed Admin Decision Breakdown */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: '10px',
          marginBottom: '10px',
        }}
      >
        {/* 1. Why / Root Cause */}
        <div style={{ padding: '11px 13px', borderRadius: '12px', backgroundColor: 'rgba(248, 113, 113, 0.06)', border: '1px solid rgba(248, 113, 113, 0.22)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#fca5a5', marginBottom: '5px' }}>
            <AlertTriangle size={14} /> {tr('1. Why This Happened (Root Cause)', '١. سبب المشكلة (التشخيص)')}
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {isTransfer
              ? tr(
                  `${rec.toBranchName} holds ${details.currentStock ?? 'low'} units${details.targetStock != null ? ` (below target of ${details.targetStock} units)` : ''}, creating a shortage risk. ${rec.fromBranchName} currently holds ${details.sourceCurrentStock ?? 'surplus'} units${details.safeTransferableExcess != null ? ` with ${details.safeTransferableExcess} safe transferable excess` : ''}.`,
                  `يمتلك فرع ${rec.toBranchName} حالياً ${details.currentStock ?? 'كمية منخفضة'} وحدة${details.targetStock != null ? ` (أقل من الحد المستهدف ${details.targetStock} وحدة)` : ''} مما يسبب خطر نفاد المخزون، بينما يمتلك ${rec.fromBranchName} رصيداً قدره ${details.sourceCurrentStock ?? 'فائض'} وحدة${details.safeTransferableExcess != null ? ` (فائض آمن للتحويل: ${details.safeTransferableExcess} وحدة)` : ''}.`,
                )
              : tr(
                  `${rec.toBranchName} holds ${details.currentStock ?? 'low'} units${details.targetStock != null ? ` (below target of ${details.targetStock} units)` : ''}, and no other branch has enough safe surplus to transfer, so external supplier purchase is required.`,
                  `يمتلك فرع ${rec.toBranchName} حالياً ${details.currentStock ?? 'كمية منخفضة'} وحدة${details.targetStock != null ? ` (أقل من الحد المستهدف ${details.targetStock} وحدة)` : ''}، ولا يوجد فائض آمن كافٍ في الفروع الأخرى، لذلك يلزم الشراء من المورد الخارجي.`,
                )}
          </p>
        </div>

        {/* 2. Calculation Breakdown */}
        <div style={{ padding: '11px 13px', borderRadius: '12px', backgroundColor: 'rgba(59, 91, 255, 0.06)', border: '1px solid rgba(59, 91, 255, 0.22)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#93a8ff', marginBottom: '5px' }}>
            <Calculator size={14} /> {tr('2. Exact Calculations', '٢. الحسابات والمعادلات')}
          </div>
          <ul style={{ margin: 0, paddingInlineStart: '16px', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            <li>
              {details.targetStock != null && details.currentStock != null
                ? tr(
                    `Shortage = Target (${details.targetStock}) − Current (${details.currentStock}) = ${gapQty} units`,
                    `العجز = المستهدف (${details.targetStock}) − الحالي (${details.currentStock}) = ${gapQty} وحدة`,
                  )
                : tr(`Recommended replenishment = ${rec.suggestedQty} units`, `الكمية المقترحة للتعويض = ${rec.suggestedQty} وحدة`)}
            </li>
            <li>
              {hasDemand
                ? tr(
                    `Demand rate: ${rec.avgDailyDemand}/day → covers ~${rec.daysOfCover} days`,
                    `معدل الاستهلاك: ${rec.avgDailyDemand} وحدة/يوم ← يكفي تقريباً ${rec.daysOfCover} يوم`,
                  )
                : tr(
                    'Daily sales history insufficient — calculated using branch Minimum/Target Stock threshold',
                    'بيانات المبيعات اليومية غير كافية — تم الحساب باستخدام قاعدة الحد الأدنى المستهدف للفرع',
                  )}
            </li>
            {isTransfer && details.safeTransferableExcess != null && (
              <li>
                {tr(
                  `Source check: ${details.safeTransferableExcess} safe excess ≥ ${rec.suggestedQty} transfer qty`,
                  `فحص المصدر: الفائض الآمن (${details.safeTransferableExcess}) ≥ الكمية المطلوبة (${rec.suggestedQty})`,
                )}
              </li>
            )}
          </ul>
        </div>

        {/* 3. Expected Benefit */}
        <div style={{ padding: '11px 13px', borderRadius: '12px', backgroundColor: 'rgba(52, 211, 153, 0.06)', border: '1px solid rgba(52, 211, 153, 0.22)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#6ee7b7', marginBottom: '5px' }}>
            <TrendingUp size={14} /> {tr('3. Expected Benefit & Impact', '٣. الفائدة والأثر المتوقع')}
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {isTransfer
              ? tr(
                  `Raises ${rec.toBranchName} stock from ${details.currentStock ?? '?'} to ${details.projectedAfter ?? `+${rec.suggestedQty}`} units, preventing stockout without extra purchasing cost and balancing excess inventory across branches.`,
                  `يرفع مخزون ${rec.toBranchName} من ${details.currentStock ?? '?'} إلى ${details.projectedAfter ?? `+${rec.suggestedQty}`} وحدة، مما يمنع نفاد الدواء دون تكلفة شراء جديدة ويوازن الفائض بين الفروع.`,
                )
              : tr(
                  `Restores ${rec.toBranchName} stock to ${details.projectedAfter ?? `+${rec.suggestedQty}`} units before depletion, ensuring uninterrupted patient supply.`,
                  `يعيد مخزون ${rec.toBranchName} إلى ${details.projectedAfter ?? `+${rec.suggestedQty}`} وحدة قبل النفاد، مما يضمن استمرار توفر الدواء للمرضى.`,
                )}
          </p>
        </div>

        {/* 4. Validation & Safety */}
        <div style={{ padding: '11px 13px', borderRadius: '12px', backgroundColor: 'rgba(167, 139, 250, 0.06)', border: '1px solid rgba(167, 139, 250, 0.22)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#c4b5fd', marginBottom: '5px' }}>
            <ShieldCheck size={14} /> {tr('4. Validation & Safety Checks', '٤. التحقق والأمان قبل الاعتماد')}
          </div>
          <ul style={{ margin: 0, paddingInlineStart: '16px', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            <li>{localizeRejectReason(rec.agentNotes.validation, tr)}</li>
            <li>
              {isTransfer
                ? tr(
                    'Source branch safety stock remains protected after transfer.',
                    'مخزون الأمان في الفرع المصدر يظل محمياً بعد التحويل.',
                  )
                : tr(
                    'Purchase order will be generated only after Admin approval.',
                    'سيتم إنشاء أمر الشراء فقط بعد موافقة الأدمن.',
                  )}
            </li>
            <li>
              {tr(
                'Backend revalidates live stock & permissions on Approve.',
                'يعيد السيرفر فحص الرصيد الفعلي والصلاحيات لحظة الضغط على موافقة.',
              )}
            </li>
          </ul>
        </div>
      </div>

      {/* Collapsible Raw Agent Logs */}
      <details>
        <summary style={{ cursor: 'pointer', fontSize: '12px', color: 'var(--text-muted)', userSelect: 'none' }}>
          {tr('View raw AI Agent trace (Monitoring / Decision / Validation)', 'عرض السجل التقني الخام للوكلاء (المراقبة / القرار / التحقق)')}
        </summary>
        <div
          style={{
            marginTop: '8px',
            padding: '10px 12px',
            borderRadius: '10px',
            backgroundColor: '#1f1f23',
            border: '1px solid var(--border-soft)',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            fontSize: '12px',
            color: 'var(--text-secondary)',
          }}
        >
          <div><strong style={{ color: 'var(--text-primary)' }}>Monitoring:</strong> {rec.agentNotes.monitoring}</div>
          <div><strong style={{ color: 'var(--text-primary)' }}>Decision:</strong> {rec.agentNotes.decision}</div>
          <div><strong style={{ color: 'var(--text-primary)' }}>Validation:</strong> {localizeRejectReason(rec.agentNotes.validation, tr)}</div>
        </div>
      </details>
    </div>
  );
}

export default function Recommendations() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const focusBranchIdRaw = searchParams.get('branchId');
  const focusBranchId = focusBranchIdRaw ? Number(focusBranchIdRaw) : null;
  const focusBranchName = searchParams.get('branchName') || '';
  const firstMatchRef = useRef(null);
  const scrolledForBranchRef = useRef(null);
  const [filterByFocusBranch, setFilterByFocusBranch] = useState(Boolean(focusBranchId));
  const { lang, tr } = usePreferences();
  const [items, setItems] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [filter, setFilter] = useState('all');
  const [recPage, setRecPage] = useState(1);
  const REC_PAGE_SIZE = 10;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [sentIds, setSentIds] = useState({});
  const [noteById, setNoteById] = useState({});

  const [showReportForm, setShowReportForm] = useState(false);
  const [showPeriodicHistory, setShowPeriodicHistory] = useState(false);
  const [shortageForm, setShortageForm] = useState({ medicineId: '', quantity: 10, notes: '' });

  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const approver = canApprove(user);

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

  const [rejectingTarget, setRejectingTarget] = useState(null);

  const REJECT_REASONS = [
    { key: 'excess_qty', label: tr('Excess quantity', 'كمية زيادة') },
    { key: 'season_ended', label: tr('Season ended', 'موسم انتهى') },
    { key: 'clinic_closed', label: tr('Doctor closed clinic', 'دكتور قفل عيادته') },
    { key: 'other', label: tr('Other reason', 'سبب آخر') },
  ];

  const handleDecision = async (id, action, notificationId = null, rejectionReason = null) => {
    if (action === 'reject' && !rejectionReason) {
      setRejectingTarget({ id, notificationId });
      return;
    }
    setBusyId(id);
    setError('');
    try {
      await decideRecommendation(id, action, user?.name, rejectionReason);
      setRejectingTarget(null);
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

  const [prevFocusBranchId, setPrevFocusBranchId] = useState(focusBranchId);
  if (prevFocusBranchId !== focusBranchId) {
    setPrevFocusBranchId(focusBranchId);
    if (focusBranchId) {
      setFilterByFocusBranch(true);
      setFilter('all');
      setRecPage(1);
    }
  }

  useEffect(() => {
    if (focusBranchId) {
      scrolledForBranchRef.current = null;
    }
  }, [focusBranchId]);

  const isRecommendationForFocusBranch = (r) => {
    if (!focusBranchId) return false;
    return (
      Number(r.toBranchId) === focusBranchId ||
      Number(r.branchId) === focusBranchId ||
      Number(r.fromBranchId) === focusBranchId ||
      (focusBranchName &&
        (String(r.toBranchName || '').toLowerCase() === focusBranchName.toLowerCase() ||
          String(r.fromBranchName || '').toLowerCase() === focusBranchName.toLowerCase()))
    );
  };

  const matchesStatusFilter = (status, activeFilter) => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'approved') return status === 'approved' || status === 'executed';
    return status === activeFilter;
  };

  const statusMatchedItems = items.filter((r) => matchesStatusFilter(r.status, filter));
  const focusBranchMatches = focusBranchId ? statusMatchedItems.filter(isRecommendationForFocusBranch) : [];
  const filtered =
    focusBranchId && filterByFocusBranch ? focusBranchMatches : statusMatchedItems;
  const periodicReports = notifications.filter(
    (n) => n.entity_type === 'ai_monitoring' || /periodic ai monitoring report/i.test(String(n.title || '')),
  );
  const escalationRequests = notifications.filter(
    (n) => n.entity_type !== 'ai_monitoring' && !/periodic ai monitoring report/i.test(String(n.title || '')),
  );
  const filteredEscalations = escalationRequests.filter((n) => {
    if (filter === 'all') return true;
    if (n.entity_type !== 'ai_recommendation') return true;
    const linked = items.find((r) => Number(r.id) === Number(n.entity_id));
    return !linked || matchesStatusFilter(linked.status, filter);
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / REC_PAGE_SIZE));
  const safePage = Math.min(recPage, totalPages);
  const pagedItems = filtered.slice((safePage - 1) * REC_PAGE_SIZE, safePage * REC_PAGE_SIZE);

  const [prevFilterKey, setPrevFilterKey] = useState(`${filter}|${filterByFocusBranch}`);
  const currentFilterKey = `${filter}|${filterByFocusBranch}`;
  if (prevFilterKey !== currentFilterKey) {
    setPrevFilterKey(currentFilterKey);
    setRecPage(1);
  }

  useEffect(() => {
    if (!loading && focusBranchId && scrolledForBranchRef.current !== focusBranchId && firstMatchRef.current) {
      scrolledForBranchRef.current = focusBranchId;
      firstMatchRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [loading, focusBranchId, pagedItems.length]);

  const clearBranchFocus = () => {
    setFilterByFocusBranch(false);
    setSearchParams({});
  };

  return (
    <div>
      {rejectingTarget && (
        <div
          style={{
            marginBottom: '16px',
            padding: '14px 16px',
            borderRadius: '12px',
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#fca5a5' }}>
            {tr(
              `Select a quick reason to reject recommendation #${rejectingTarget.id}:`,
              `اختر سبب سريع لرفض التوصية #${rejectingTarget.id} (يساعد الـ AI في تحسين التوصيات القادمة):`,
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {REJECT_REASONS.map((r) => (
              <Button
                key={r.key}
                variant="danger"
                disabled={busyId === rejectingTarget.id}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={() => handleDecision(rejectingTarget.id, 'reject', rejectingTarget.notificationId, r.label)}
              >
                {r.label}
              </Button>
            ))}
            <Button
              variant="secondary"
              style={{ padding: '6px 12px', fontSize: '12.5px' }}
              onClick={() => setRejectingTarget(null)}
            >
              {tr('Cancel', 'إلغاء')}
            </Button>
          </div>
        </div>
      )}
      <PageHeader
        title={lang === 'ar' ? 'توصيات الذكاء الاصطناعي' : 'Recommendations'}
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {!isAdmin && (
              <Button onClick={() => setShowReportForm((v) => !v)}>
                <Plus size={15} /> {lang === 'ar' ? 'إبلاغ الأدمن بنواقص' : 'Report Shortage to Admin'}
              </Button>
            )}
            {[
              { key: 'all', label: tr('All', 'الكل') },
              { key: 'pending', label: tr('Pending', 'قيد المراجعة') },
              { key: 'approved', label: tr('Approved', 'تمت الموافقة') },
              { key: 'rejected', label: tr('Rejected', 'مرفوض') },
            ].map((tab) => (
              <Button
                key={tab.key}
                variant={filter === tab.key ? 'primary' : 'secondary'}
                onClick={() => setFilter(tab.key)}
              >
                {tab.label}
              </Button>
            ))}
          </div>
        }
      />

      {focusBranchId && (
        <Card
          style={{
            marginBottom: '16px',
            borderColor: 'var(--forest)',
            background: 'linear-gradient(135deg, color-mix(in srgb, var(--forest) 14%, var(--bg-surface)), var(--bg-surface))',
            padding: '14px 18px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  background: 'color-mix(in srgb, var(--forest) 18%, transparent)',
                  border: '1px solid var(--forest)',
                  color: 'var(--forest)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Building2 size={16} />
              </span>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {tr(
                    `Rebalance Focus: ${focusBranchName || `Branch #${focusBranchId}`}`,
                    `تركيز الموازنة: ${focusBranchName || `فرع #${focusBranchId}`}`,
                  )}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  {tr(
                    `Showing ${focusBranchMatches.length} live AI recommendation(s) linked to this branch.`,
                    `عرض ${focusBranchMatches.length} توصية ذكاء اصطناعي مرتبطة بهذا الفرع.`,
                  )}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Button
                variant="secondary"
                style={{ fontSize: '12px', padding: '6px 12px' }}
                onClick={() => setFilterByFocusBranch((v) => !v)}
              >
                {filterByFocusBranch
                  ? tr('Show All Branches (Keep Highlight)', 'عرض كل الفروع (مع الإبراز)')
                  : tr('Filter Only This Branch', 'تصفية هذا الفرع فقط')}
              </Button>
              <Button
                variant="secondary"
                style={{ fontSize: '12px', padding: '6px 10px' }}
                onClick={clearBranchFocus}
                aria-label={tr('Clear branch focus', 'إلغاء التركيز على الفرع')}
              >
                <X size={14} />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {notice && (
        <Card style={{ marginBottom: '14px', borderColor: 'var(--forest)' }}>
          <p style={{ margin: 0, color: 'var(--forest)', fontWeight: 600, fontSize: '13.5px' }}>{notice}</p>
        </Card>
      )}

      {/* Dedicated Collapsible Periodic AI Monitoring Summary */}
      {isAdmin && periodicReports.length > 0 && (
        <Card style={{ marginBottom: '16px', borderColor: 'rgba(56, 189, 248, 0.35)', backgroundColor: 'rgba(56, 189, 248, 0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '999px',
                  backgroundColor: 'rgba(56, 189, 248, 0.16)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  color: '#38bdf8',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Activity size={16} />
              </span>
              <div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#bae6fd' }}>
                  {tr('Periodic AI Monitoring Summary', 'ملخص تقارير المراقبة الدورية للذكاء الاصطناعي')} ({periodicReports.length})
                </h3>
                <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                  {periodicReports[0].message}
                  {periodicReports[0].created_at ? ` • ${formatDateTime(periodicReports[0].created_at)}` : ''}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {periodicReports.length > 1 && (
                <Button
                  variant="secondary"
                  style={{ padding: '6px 10px', fontSize: '12px' }}
                  onClick={() => setShowPeriodicHistory((v) => !v)}
                >
                  {showPeriodicHistory ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  {showPeriodicHistory
                    ? tr('Hide History', 'إخفاء السجل')
                    : tr(`Show History (${periodicReports.length - 1})`, `عرض السجل (${periodicReports.length - 1})`)}
                </Button>
              )}
              <Button
                variant="secondary"
                style={{ padding: '6px 10px', fontSize: '12px' }}
                onClick={async () => {
                  await Promise.all(periodicReports.map((r) => markNotificationRead(r.notification_id).catch(() => {})));
                  load();
                }}
              >
                {tr('Dismiss All', 'تجاهل الكل')}
              </Button>
            </div>
          </div>
          {showPeriodicHistory && periodicReports.length > 1 && (
            <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid var(--border-soft)', paddingTop: '10px' }}>
              {periodicReports.slice(1, 10).map((rep) => (
                <div key={rep.notification_id} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '12px', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
                  <span>{rep.message}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{formatDateTime(rep.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Admin Escalation Notifications from Branch Staff */}
      {isAdmin && filteredEscalations.length > 0 && (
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
              {lang === 'ar' ? 'طلبات وتنبيهات الفروع للأدمن' : 'Branch Requests & AI Escalations'} ({filteredEscalations.length})
            </h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {filteredEscalations.slice(0, 6).map((n) => {
              const linkedRec = n.entity_type === 'ai_recommendation'
                ? items.find((r) => Number(r.id) === Number(n.entity_id))
                : null;
              return (
                <div
                  key={n.notification_id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    padding: '14px 16px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--bg-muted)',
                    border: '1px solid var(--border-soft)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '13px', flex: '1 1 300px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: '14.5px', color: 'var(--text-primary)' }}>{n.title}</span>
                        {linkedRec && <StatusBadge status={linkedRec.type} />}
                        {linkedRec && <StatusBadge status={linkedRec.status} />}
                        {linkedRec && (
                          <span
                            style={{
                              fontSize: '11px',
                              padding: '2px 8px',
                              borderRadius: '999px',
                              backgroundColor: 'rgba(59, 91, 255, 0.12)',
                              border: '1px solid rgba(59, 91, 255, 0.28)',
                              color: '#93a8ff',
                              fontWeight: 600,
                            }}
                          >
                            {Math.round(linkedRec.confidence * 100)}% {tr('AI Confidence', 'ثقة الذكاء الاصطناعي')}
                          </span>
                        )}
                      </div>
                      <div style={{ color: 'var(--text-secondary)', marginTop: '4px' }}>{n.message}</div>
                      {n.created_at && (
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                          {formatDateTime(n.created_at)}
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
                            <XCircle size={14} /> {tr('Reject', 'رفض')}
                          </Button>
                          <Button
                            variant="success"
                            disabled={busyId === linkedRec.id}
                            style={{ padding: '6px 12px', fontSize: '12px' }}
                            onClick={() => handleDecision(linkedRec.id, 'approve', n.notification_id)}
                          >
                            <CheckCircle2 size={14} /> {tr('Approve & Execute', 'موافقة وتنفيذ')}
                          </Button>
                        </>
                      )}
                      <Button
                        variant="primary"
                        style={{ padding: '6px 10px', fontSize: '12px' }}
                        onClick={() => navigate(resolveNotificationRoute(n, isAdmin))}
                      >
                        <ExternalLink size={13} /> {tr('View', 'عرض')}
                      </Button>
                      <Button
                        variant="secondary"
                        style={{ padding: '6px 10px', fontSize: '12px' }}
                        onClick={() => markNotificationRead(n.notification_id).then(load).catch(() => {})}
                      >
                        {tr('Dismiss', 'تجاهل')}
                      </Button>
                    </div>
                  </div>

                  {linkedRec ? (
                    <RecommendationBreakdown rec={linkedRec} tr={tr} compact />
                  ) : (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                        gap: '10px',
                      }}
                    >
                      <div style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: 'rgba(59, 91, 255, 0.06)', border: '1px solid rgba(59, 91, 255, 0.2)' }}>
                        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#93a8ff', marginBottom: '4px' }}>
                          {tr('Notification Summary', 'ملخص التنبيه')}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{n.message}</div>
                      </div>
                      <div style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: 'rgba(167, 139, 250, 0.06)', border: '1px solid rgba(167, 139, 250, 0.2)' }}>
                        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#c4b5fd', marginBottom: '4px' }}>
                          {tr('Status & Action', 'الحالة والإجراء')}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                          {tr(
                            'Historical/archived escalation notice. Dismiss to clear from active queue, or review active recommendations below.',
                            'تنبيه مؤرشف أو غير مرتبط بتوصية معلقة حالياً. يمكنك تجاهله لإخفائه أو مراجعة التوصيات النشطة بالأسفل.',
                          )}
                        </div>
                      </div>
                    </div>
                  )}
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

      <AsyncState loading={loading} error={error} empty={!loading && filtered.length === 0} emptyMessage={focusBranchId && filterByFocusBranch ? tr(`No active AI recommendations currently open for ${focusBranchName || `Branch #${focusBranchId}`}.`, `لا توجد توصيات ذكاء اصطناعي نشطة حالياً لفرع ${focusBranchName || `#${focusBranchId}`}.`) : tr('No recommendations found.', 'لا توجد توصيات حالياً.')}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {pagedItems.map((rec, idx) => {
            const isHighlightedBranch = isRecommendationForFocusBranch(rec);
            const isFirstHighlighted = isHighlightedBranch && pagedItems.findIndex(isRecommendationForFocusBranch) === idx;
            const hasDemand = rec.avgDailyDemand > 0;
            const canDecideThisRec =
              isAdmin ||
              (approver &&
                user?.branchId &&
                (rec.type === 'transfer'
                  ? Number(user.branchId) === Number(rec.fromBranchId)
                  : Number(user.branchId) === Number(rec.toBranchId)));

            return (
              <div
                key={rec.id}
                ref={isFirstHighlighted ? firstMatchRef : undefined}
              >
              <Card
                className={isHighlightedBranch ? 'rec-branch-highlight' : ''}
                style={{ padding: '20px' }}
              >
                {/* Card Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>{rec.medicineName}</h3>
                      {isHighlightedBranch && (
                        <span
                          style={{
                            fontSize: '11px',
                            padding: '3px 9px',
                            borderRadius: '999px',
                            backgroundColor: 'color-mix(in srgb, var(--forest) 18%, transparent)',
                            border: '1px solid var(--forest)',
                            color: 'var(--forest)',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Building2 size={11} />
                          {focusBranchName || rec.toBranchName}
                        </span>
                      )}
                      <StatusBadge status={rec.type} />
                      <StatusBadge status={rec.status} />
                      <span
                        style={{
                          fontSize: '11.5px',
                          padding: '2px 8px',
                          borderRadius: '999px',
                          backgroundColor: 'rgba(59, 91, 255, 0.12)',
                          border: '1px solid rgba(59, 91, 255, 0.28)',
                          color: '#93a8ff',
                          fontWeight: 600,
                        }}
                      >
                        {Math.round(rec.confidence * 100)}% {tr('AI Confidence', 'ثقة الذكاء الاصطناعي')}
                      </span>
                    </div>
                    <p style={{ margin: '6px 0 0', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
                      {tr('Action:', 'الإجراء:')} <strong style={{ color: '#3b5bff' }}>{rec.suggestedQty} {tr('units', 'وحدة')}</strong>{' '}
                      {tr('from', 'من')} <strong style={{ color: 'var(--text-primary)' }}>{rec.fromBranchName}</strong>{' '}
                      {tr('to', 'إلى')} <strong style={{ color: 'var(--text-primary)' }}>{rec.toBranchName}</strong>
                      {rec.batchNumber ? ` (${tr('Batch', 'دفعة')} ${rec.batchNumber})` : ''}
                    </p>
                  </div>

                  <div style={{ textAlign: 'end', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                    <div>
                      <strong style={{ color: 'var(--text-primary)' }}>{tr('Avg Demand:', 'متوسط الاستهلاك:')}</strong>{' '}
                      {hasDemand
                        ? `${rec.avgDailyDemand} ${tr('units/day', 'وحدة/يوم')}`
                        : tr('No sales history (Min-stock rule)', 'لا توجد مبيعات كافية (قاعدة الحد الأدنى)')}
                    </div>
                    <div style={{ marginTop: '3px' }}>
                      <strong style={{ color: 'var(--text-primary)' }}>{tr('Coverage:', 'التغطية:')}</strong>{' '}
                      {rec.daysOfCover != null
                        ? `${rec.daysOfCover} ${tr('days', 'يوم')}`
                        : tr('Target-stock based', 'بناءً على المخزون المستهدف')}
                      {rec.createdAt ? ` • ${new Date(rec.createdAt).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
                    </div>
                  </div>
                </div>

                <div style={{ marginBottom: rec.status === 'pending' ? '14px' : 0 }}>
                  <RecommendationBreakdown rec={rec} tr={tr} />
                </div>

                {rec.status === 'pending' && canDecideThisRec && (
                  <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    <Button
                      variant="danger"
                      disabled={busyId === rec.id}
                      onClick={() => handleDecision(rec.id, 'reject')}
                    >
                      <XCircle size={15} /> {tr('Reject', 'رفض')}
                    </Button>
                    <Button
                      variant="success"
                      disabled={busyId === rec.id}
                      onClick={() => handleDecision(rec.id, 'approve')}
                    >
                      <CheckCircle2 size={15} /> {tr('Approve & Execute', 'موافقة وتنفيذ')}
                    </Button>
                  </div>
                )}

                {rec.status === 'pending' && !canDecideThisRec && (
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
              </div>
            );
          })}
        </div>
        {filtered.length > REC_PAGE_SIZE && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              {tr(`Page ${safePage} of ${totalPages} (${filtered.length} recommendations)`, `صفحة ${safePage} من ${totalPages} (${filtered.length} توصية)`)}
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button variant="secondary" disabled={safePage <= 1} onClick={() => setRecPage((p) => Math.max(1, p - 1))}>
                {tr('Previous', 'السابق')}
              </Button>
              <Button variant="secondary" disabled={safePage >= totalPages} onClick={() => setRecPage((p) => Math.min(totalPages, p + 1))}>
                {tr('Next', 'التالي')}
              </Button>
            </div>
          </div>
        )}
      </AsyncState>
    </div>
  );
}
