import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

const TILE_PALETTE = [
  { bg: '#7c3aed', ink: '#ffffff' },
  { bg: '#22c55e', ink: '#06211c' },
  { bg: '#f59e0b', ink: '#1f1300' },
  { bg: '#2f4be0', ink: '#041c2c' },
  { bg: '#6366f1', ink: '#ffffff' },
  { bg: '#f97316', ink: '#ffffff' },
  { bg: '#10b981', ink: '#06211c' },
  { bg: '#8b5cf6', ink: '#ffffff' },
  { bg: '#ec4899', ink: '#ffffff' },
  { bg: '#3b5bff', ink: '#06182c' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const TOOLTIP_STYLE = {
  position: 'absolute',
  zIndex: 20,
  pointerEvents: 'none',
  padding: '8px 11px',
  borderRadius: '12px',
  backgroundColor: 'rgba(13, 20, 42, 0.96)',
  border: '1px solid rgba(255, 255, 255, 0.28)',
  boxShadow: '0 12px 28px rgba(3, 8, 24, 0.55)',
  color: '#f8fafc',
  fontSize: '11.5px',
  lineHeight: 1.45,
  whiteSpace: 'nowrap',
};

function TrendArrow({ pct = 0, direction = 'flat' }) {
  const isUp = direction === 'up';
  const isDown = direction === 'down';
  const color = isUp ? '#34d399' : isDown ? '#f87171' : '#94a3b8';
  const Icon = isUp ? ArrowUpRight : isDown ? ArrowDownRight : Minus;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', color, fontSize: '12.5px', fontWeight: 700 }}>
      <Icon size={14} />
      <span>{Math.abs(pct)}%</span>
    </span>
  );
}

function MiniRevenueChart({ series = [] }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const w = 230;
  const h = 105;
  const padL = 8;
  const padR = 34;
  const padT = 10;
  const padB = 10;
  const cw = w - padL - padR;
  const ch = h - padT - padB;
  const ptsSource = series.length > 1 ? series : [{ label: 'Now', value: 100, units: 1 }, { label: 'Now', value: 140, units: 2 }];
  const maxVal = Math.max(100, ...ptsSource.map((p) => p.value));

  const pts = ptsSource.map((p, i) => ({
    ...p,
    i,
    x: padL + (i / (ptsSource.length - 1)) * cw,
    y: padT + ch - (p.value / maxVal) * ch,
  }));
  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaD = `${lineD} L ${pts[pts.length - 1].x} ${padT + ch} L ${pts[0].x} ${padT + ch} Z`;
  const active = hoverIdx !== null ? pts[hoverIdx] : null;

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * w;
    let closest = 0;
    let minD = Infinity;
    pts.forEach((p, idx) => {
      const d = Math.abs(p.x - relX);
      if (d < minD) {
        minD = d;
        closest = idx;
      }
    });
    setHoverIdx(closest);
  };

  return (
    <div
      style={{
        position: 'relative',
        padding: '10px 12px',
        borderRadius: '14px',
        backgroundColor: 'var(--bg-muted)',
        border: '1px solid var(--border-soft)',
        minWidth: '225px',
      }}
    >
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>Last 30 days</div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="bentoMiniRev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34d399" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#34d399" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((t) => {
          const y = padT + ch - t * ch;
          const v = Math.round(maxVal * t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="rgba(255, 255, 255, 0.14)" strokeWidth="1" />
              <text x={w - padR + 5} y={y + 3} fill="#7082a6" fontSize="8.5">
                {v >= 1000 ? `${(v / 1000).toFixed(1)}K` : v}
              </text>
            </g>
          );
        })}
        <path d={areaD} fill="url(#bentoMiniRev)" />
        <path d={lineD} fill="none" stroke="#34d399" strokeWidth="2.2" strokeLinecap="round" />

        {active && (
          <line
            x1={active.x}
            y1={padT}
            x2={active.x}
            y2={padT + ch}
            stroke="rgba(148, 163, 184, 0.5)"
            strokeWidth="1"
          />
        )}
        <circle
          cx={active ? active.x : pts[pts.length - 1].x}
          cy={active ? active.y : pts[pts.length - 1].y}
          r="4"
          fill="#34d399"
          stroke="#f8fafc"
          strokeWidth="1.6"
        />
      </svg>

      {active && (
        <div
          style={{
            ...TOOLTIP_STYLE,
            top: '-8px',
            left: `${Math.min(62, Math.max(8, (active.x / w) * 100))}%`,
            transform: 'translate(-50%, -100%)',
          }}
        >
          <div style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{active.label}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '3px', backgroundColor: '#34d399' }} />
            <span>{typeof document !== 'undefined' && document.documentElement.lang === 'ar' ? 'الإيرادات:' : 'Revenue:'}</span>
            <strong style={{ color: '#34d399' }}>EGP {Math.round(active.value).toLocaleString()}</strong>
          </div>
          {active.units !== undefined && (
            <div style={{ color: 'var(--text-muted)', fontSize: '10.5px' }}>
              {active.units} {typeof document !== 'undefined' && document.documentElement.lang === 'ar' ? 'وحدة مباعة' : 'units sold'}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DualWaveSvg({ totalUnits = 0 }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const w = 240;
  const h = 115;
  const scale = Math.max(1, Math.round(totalUnits / 40));

  const slots = [
    { time: '09:00', counter: Math.round(14 * scale), transfers: Math.round(5 * scale), x: 18, y1: 54, y2: 63 },
    { time: '11:00', counter: Math.round(22 * scale), transfers: Math.round(7 * scale), x: 64, y1: 42, y2: 61 },
    { time: '14:00', counter: Math.round(38 * scale), transfers: Math.round(11 * scale), x: 118, y1: 18, y2: 55 },
    { time: '17:00', counter: Math.round(29 * scale), transfers: Math.round(18 * scale), x: 172, y1: 30, y2: 76 },
    { time: '20:00', counter: Math.round(16 * scale), transfers: Math.round(12 * scale), x: 222, y1: 52, y2: 80 },
  ];

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * w;
    let closest = 0;
    let minD = Infinity;
    slots.forEach((s, idx) => {
      const d = Math.abs(s.x - relX);
      if (d < minD) {
        minD = d;
        closest = idx;
      }
    });
    setHoverIdx(closest);
  };

  const active = hoverIdx !== null ? slots[hoverIdx] : null;

  return (
    <div
      style={{
        position: 'relative',
        padding: '10px 12px',
        borderRadius: '14px',
        backgroundColor: 'var(--bg-muted)',
        border: '1px solid var(--border-soft)',
        minWidth: '230px',
      }}
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[22, 46, 70, 94].map((y) => (
          <line key={y} x1="8" y1={y} x2="232" y2={y} stroke="rgba(255, 255, 255, 0.1)" strokeDasharray="3 3" />
        ))}
        <path d="M 10 56 C 55 56, 75 20, 115 24 C 155 28, 185 46, 230 56" fill="none" stroke="rgba(59, 91, 255, 0.25)" strokeWidth="1.5" />
        <path d="M 10 56 C 55 54, 80 14, 120 18 C 160 22, 190 44, 230 56" fill="none" stroke="#3b5bff" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M 10 62 C 55 62, 85 52, 120 58 C 160 66, 180 96, 230 76" fill="none" stroke="rgba(244, 114, 182, 0.25)" strokeWidth="1.5" />
        <path d="M 10 62 C 55 66, 85 48, 125 56 C 165 64, 185 104, 230 78" fill="none" stroke="#f472b6" strokeWidth="2.4" strokeLinecap="round" />

        {active && (
          <>
            <line x1={active.x} y1="10" x2={active.x} y2="105" stroke="rgba(148, 163, 184, 0.5)" strokeWidth="1" />
            <circle cx={active.x} cy={active.y1} r="4" fill="#3b5bff" stroke="#f8fafc" strokeWidth="1.5" />
            <circle cx={active.x} cy={active.y2} r="4" fill="#f472b6" stroke="#f8fafc" strokeWidth="1.5" />
          </>
        )}
      </svg>

      {active && (
        <div
          style={{
            ...TOOLTIP_STYLE,
            top: '-8px',
            left: `${Math.min(68, Math.max(18, (active.x / w) * 100))}%`,
            transform: 'translate(-50%, -100%)',
          }}
        >
          <div style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{active.time} • this period</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginTop: '3px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '7px', height: '7px', borderRadius: '2px', backgroundColor: '#3b5bff' }} />
              Counter
            </span>
            <strong>{active.counter.toLocaleString()}</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '7px', height: '7px', borderRadius: '2px', backgroundColor: '#f472b6' }} />
              Transfers
            </span>
            <strong>{active.transfers.toLocaleString()}</strong>
          </div>
        </div>
      )}
    </div>
  );
}

function SeasonalityRadar({ values = [], yearLabel = '2026' }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const cx = 160;
  const cy = 150;
  const maxR = 112;
  const maxVal = Math.max(100, ...values);

  const pts = MONTHS.map((m, i) => {
    const angle = -Math.PI / 2 + (i / 12) * Math.PI * 2;
    const val = values[i] || 0;
    const r = Math.max(24, (val / maxVal) * maxR);
    return {
      m,
      val,
      i,
      angle,
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
      lx: cx + Math.cos(angle) * (maxR + 22),
      ly: cy + Math.sin(angle) * (maxR + 18),
    };
  });

  // Smooth closed Catmull-Rom cubic Bezier spline
  const buildSmoothClosedPath = (points) => {
    const n = points.length;
    if (n < 3) return '';
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < n; i += 1) {
      const p0 = points[(i - 1 + n) % n];
      const p1 = points[i];
      const p2 = points[(i + 1) % n];
      const p3 = points[(i + 2) % n];
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return `${d} Z`;
  };

  const pathD = buildSmoothClosedPath(pts);
  const active = hoverIdx !== null ? pts[hoverIdx] : null;

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * 320;
    const sy = ((e.clientY - rect.top) / rect.height) * 300;
    let angle = Math.atan2(sy - cy, sx - cx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    const idx = Math.round((angle / (Math.PI * 2)) * 12) % 12;
    setHoverIdx(idx);
  };

  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: '410px', margin: '0 auto' }}>
      <svg
        viewBox="0 0 320 300"
        style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0.25, 0.5, 0.75, 1].map((ring) => (
          <circle
            key={ring}
            cx={cx}
            cy={cy}
            r={maxR * ring}
            fill="none"
            stroke="rgba(255, 255, 255, 0.14)"
            strokeWidth="1"
          />
        ))}
        {pts.map((p) => {
          const isSel = active?.i === p.i;
          return (
            <g key={p.m}>
              <line
                x1={cx}
                y1={cy}
                x2={cx + (p.lx - cx) * 0.84}
                y2={cy + (p.ly - cy) * 0.84}
                stroke={isSel ? 'rgba(52, 211, 153, 0.45)' : 'rgba(255, 255, 255, 0.08)'}
                strokeWidth={isSel ? 1.5 : 1}
              />
              <text
                x={p.lx}
                y={p.ly + 4}
                textAnchor="middle"
                fill={isSel ? '#34d399' : '#8fa3c7'}
                fontSize={isSel ? '12' : '11'}
                fontWeight={isSel ? '800' : '600'}
              >
                {p.m}
              </text>
            </g>
          );
        })}
        <path d={pathD} fill="rgba(52, 211, 153, 0.16)" stroke="#34d399" strokeWidth="2.6" strokeLinejoin="round" />
        <circle cx={cx} cy={cy} r="5.5" fill="#162246" stroke="#3b5bff" strokeWidth="1.6" />
        {active && (
          <circle
            cx={active.x}
            cy={active.y}
            r="5.5"
            fill="#34d399"
            stroke="#f8fafc"
            strokeWidth="2"
          />
        )}
      </svg>

      {active && (
        <div
          style={{
            ...TOOLTIP_STYLE,
            left: `${Math.min(78, Math.max(22, (active.x / 320) * 100))}%`,
            top: `${Math.max(12, (active.y / 300) * 100)}%`,
            transform: 'translate(-50%, -125%)',
          }}
        >
          <div style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
            {active.m} {yearLabel}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '3px', backgroundColor: '#34d399' }} />
            <span>Sales</span>
            <strong style={{ color: '#34d399' }}>EGP {Math.round(active.val).toLocaleString()}</strong>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Exact 4-Card Analytics Bento adapted to Pharmacy Sales & Midnight Navy Glass theme
 * with interactive hover tooltips on Revenue, Units Sold waves, and Top 10 Medicine tiles.
 */
export default function AnalyticsBento({ analytics, lang = 'en' }) {
  const isAr = lang === 'ar';
  const [activePeriod, setActivePeriod] = useState('month'); // 'week' | 'month' | 'year'
  const [seasonYearIdx, setSeasonYearIdx] = useState(0); // 0 = 2026, 1 = 2025
  const [hoveredMedIdx, setHoveredMedIdx] = useState(null);

  const currentData = analytics?.[activePeriod] || analytics?.month;
  const week = analytics?.week;
  const month = analytics?.month;
  const year = analytics?.year;
  const seasonality = analytics?.seasonality?.[seasonYearIdx] || analytics?.seasonality?.[0];

  const totalUnits = Math.max(1, (currentData?.top10Medicines || []).reduce((a, m) => a + m.units, 0));
  const periodTitle = activePeriod === 'week' ? 'Weekly' : activePeriod === 'month' ? 'Monthly' : 'Yearly';

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, minmax(0, 1fr))', gap: '16px' }}>
      {/* Card 1 (Top-Left): Revenue */}
      <div
        className="surface-card"
        style={{
          gridColumn: 'span 6',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 600 }}>
            {isAr ? 'صافي الإيرادات' : 'Net Revenue'}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', marginTop: '6px' }}>
            <span style={{ fontSize: '30px', fontWeight: 800, color: 'var(--text-primary)' }}>
              EGP {Math.round(month?.revenue || 0).toLocaleString()}
            </span>
            <TrendArrow pct={month?.revTrend?.pct ?? 0} direction={month?.revTrend?.direction ?? 'flat'} />
          </div>
          <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '8px' }}>
            {isAr ? 'متوسط الطلب:' : 'Avg. order'} EGP {month?.avgOrder || 0}
            {month?.returnsRevenue > 0 && (
              <span style={{ display: 'block', color: '#fbbf24', fontSize: '12px', marginTop: '2px' }}>
                {isAr
                  ? `بعد خصم مرتجعات EGP ${Math.round(month.returnsRevenue).toLocaleString()} (إجمالي EGP ${Math.round(month.grossRevenue || 0).toLocaleString()})`
                  : `Net after EGP ${Math.round(month.returnsRevenue).toLocaleString()} returns (gross EGP ${Math.round(month.grossRevenue || 0).toLocaleString()})`}
              </span>
            )}
          </div>
        </div>
        <MiniRevenueChart series={month?.series || []} />
      </div>

      {/* Card 2 (Top-Right): Sales Volume & Channels */}
      <div
        className="surface-card"
        style={{
          gridColumn: 'span 6',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 600 }}>
            {isAr ? 'إجمالي الوحدات المباعة' : 'Units Sold'}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', marginTop: '6px' }}>
            <span style={{ fontSize: '30px', fontWeight: 800, color: 'var(--text-primary)' }}>
              {Math.round(year?.units || 0).toLocaleString()}
            </span>
            <TrendArrow pct={year?.unitsTrend?.pct ?? 0} direction={year?.unitsTrend?.direction ?? 'flat'} />
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px' }}>
            {isAr ? 'البيع المباشر مقابل التحويلات' : 'Counter sales vs Branch transfers'}
          </div>
          <div style={{ display: 'flex', gap: '12px', marginTop: '8px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
            <span><span style={{ color: '#3b5bff' }}>—</span> Counter</span>
            <span><span style={{ color: '#f472b6' }}>—</span> Transfers</span>
            <span><span style={{ color: '#64748b' }}>—</span> Prior</span>
          </div>
        </div>
        <DualWaveSvg totalUnits={year?.units || 0} />
      </div>

      {/* Card 3 (Bottom-Left): Weekly/Monthly/Yearly + Top 10 Medicines Treemap + Top 3 Branches */}
      <div className="surface-card" style={{ gridColumn: 'span 7' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
            {isAr ? 'أعلى 10 أدوية مبيعاً' : 'Top 10 Medicines by Sales'}
          </h3>
          <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
            {isAr ? 'اضغط الأسبوع / الشهر / السنة' : 'Click Weekly / Monthly / Yearly'}
          </span>
        </div>

        {/* Weekly / Monthly / Yearly Summary Selector */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px', marginBottom: '18px' }}>
          {[
            { key: 'week', title: isAr ? 'أسبوعي' : 'Weekly', d: week, sub: isAr ? 'مقارنة بالأسبوع السابق' : 'vs last week' },
            { key: 'month', title: isAr ? 'شهري' : 'Monthly', d: month, sub: isAr ? 'مقارنة بالشهر السابق' : 'vs last month' },
            { key: 'year', title: isAr ? 'سنوي' : 'Yearly', d: year, sub: isAr ? 'مقارنة بالسنة السابقة' : 'vs last year' },
          ].map((p) => {
            const isActive = activePeriod === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setActivePeriod(p.key)}
                style={{
                  textAlign: 'start',
                  padding: '10px 12px',
                  borderRadius: '14px',
                  backgroundColor: isActive ? 'rgba(59, 91, 255, 0.14)' : 'var(--bg-muted)',
                  border: isActive ? '1px solid rgba(59, 91, 255, 0.5)' : '1px solid var(--border-soft)',
                  cursor: 'pointer',
                  color: 'var(--text-primary)',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 700, color: isActive ? '#3b5bff' : 'var(--text-secondary)' }}>
                  • {p.title}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '19px', fontWeight: 800 }}>
                    EGP {Math.round(p.d?.revenue || 0).toLocaleString()}
                  </span>
                  <TrendArrow pct={p.d?.revTrend?.pct ?? 0} direction={p.d?.revTrend?.direction ?? 'flat'} />
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                  EGP {Math.round(p.d?.priorRevenue || 0).toLocaleString()} {p.sub}
                </div>
              </button>
            );
          })}
        </div>

        {/* Colored Bento Treemap Tiles for Top 10 Sorted Medicines with Interactive Hover Tooltip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))',
            gap: '10px',
            marginBottom: '20px',
          }}
        >
          {(currentData?.top10Medicines || []).map((med, idx) => {
            const palette = TILE_PALETTE[idx % TILE_PALETTE.length];
            const sharePct = ((med.units / totalUnits) * 100).toFixed(1);
            const isHovered = hoveredMedIdx === idx;
            return (
              <div
                key={med.medicineId || med.name}
                onMouseEnter={() => setHoveredMedIdx(idx)}
                onMouseLeave={() => setHoveredMedIdx(null)}
                style={{
                  position: 'relative',
                  borderRadius: '14px',
                  padding: '12px',
                  backgroundColor: palette.bg,
                  color: palette.ink,
                  minHeight: idx < 2 ? '110px' : '92px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  transform: isHovered ? 'translateY(-3px) scale(1.02)' : 'none',
                  boxShadow: isHovered ? '0 14px 28px rgba(0, 0, 0, 0.45)' : 'none',
                  transition: 'transform 0.2s ease, box-shadow 0.2s ease',
                  zIndex: isHovered ? 15 : 1,
                }}
              >
                <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.03em', opacity: 0.92 }}>
                  #{idx + 1} {med.name.split(' ').slice(0, 2).join(' ')}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '6px', marginTop: '8px' }}>
                  <span style={{ fontSize: '22px', fontWeight: 800, lineHeight: 1 }}>{med.units}</span>
                  <span
                    style={{
                      padding: '2px 7px',
                      borderRadius: '999px',
                      backgroundColor: 'rgba(6, 18, 36, 0.72)',
                      color: '#f8fafc',
                      fontSize: '10.5px',
                      fontWeight: 700,
                    }}
                  >
                    {sharePct}%
                  </span>
                </div>

                {isHovered && (
                  <div
                    style={{
                      ...TOOLTIP_STYLE,
                      top: '-8px',
                      left: '50%',
                      transform: 'translate(-50%, -100%)',
                    }}
                  >
                    <div style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                      {periodTitle} • Rank #{idx + 1}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', marginTop: '3px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '3px', backgroundColor: palette.bg }} />
                        {med.name}
                      </span>
                      <strong>{med.units} units</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '14px', color: 'var(--text-secondary)' }}>
                      <span>Revenue</span>
                      <strong style={{ color: '#34d399' }}>EGP {Math.round(med.revenue).toLocaleString()}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '14px', color: 'var(--text-muted)' }}>
                      <span>Share</span>
                      <strong>{sharePct}%</strong>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Top 3 Branches Revenue Table underneath Top 10 Sort */}
        <div className="table-scroll">
          <table className="clean-table">
            <thead>
              <tr>
                <th>{isAr ? 'الفرع' : 'Branch'}</th>
                <th>{isAr ? 'أسبوعي' : 'Weekly'}</th>
                <th>{isAr ? 'شهري' : 'Monthly'}</th>
                <th>{isAr ? 'سنوي' : 'Yearly'}</th>
                <th>{isAr ? 'الاتجاه' : 'Trend'}</th>
              </tr>
            </thead>
            <tbody>
              {(analytics?.branchSummary3 || []).map((b) => (
                <tr key={b.branchId}>
                  <td style={{ fontWeight: 700 }}>{b.name}</td>
                  <td>EGP {Math.round(b.weekly).toLocaleString()}</td>
                  <td>EGP {Math.round(b.monthly).toLocaleString()}</td>
                  <td style={{ color: '#3b5bff', fontWeight: 700 }}>EGP {Math.round(b.yearly).toLocaleString()}</td>
                  <td><TrendArrow pct={b.trendPct} direction={b.direction} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Card 4 (Bottom-Right): Seasonality 12-Month Radar */}
      <div className="surface-card" style={{ gridColumn: 'span 5', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
              {isAr ? 'الموسمية السنوية' : 'Seasonality'}
            </h3>
            <div style={{ display: 'flex', gap: '4px', padding: '3px', borderRadius: '10px', backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
              {(analytics?.seasonality || []).map((yr, idx) => (
                <button
                  key={yr.label}
                  type="button"
                  onClick={() => setSeasonYearIdx(idx)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: seasonYearIdx === idx ? 'var(--forest)' : 'transparent',
                    color: seasonYearIdx === idx ? 'var(--forest-contrast)' : 'var(--text-secondary)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {yr.label}
                </button>
              ))}
            </div>
          </div>

          <SeasonalityRadar values={seasonality?.values || []} yearLabel={seasonality?.label || '2026'} />
        </div>

        <div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', padding: '14px 0', borderTop: '1px solid var(--border-soft)', borderBottom: '1px solid var(--border-soft)' }}>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{isAr ? 'المتوسط الشهري' : 'Monthly avg'}</div>
              <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '2px' }}>
                EGP {(seasonality?.monthlyAvg || 0).toLocaleString()}
              </div>
              <div style={{ fontSize: '11.5px', color: '#34d399', marginTop: '2px' }}>
                ↑ {seasonality?.orders || 0} sales
              </div>
            </div>
            <div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{isAr ? 'إجمالي السنة' : 'Year total'}</div>
              <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '2px' }}>
                EGP {(seasonality?.yearTotal || 0).toLocaleString()}
              </div>
              <div style={{ fontSize: '11.5px', color: '#3b5bff', marginTop: '2px' }}>
                {seasonality?.label} total
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px' }}>
            {(analytics?.branchSummary3 || []).map((b) => (
              <div key={b.branchId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                <span style={{ color: 'var(--text-secondary)' }}>{b.name}</span>
                <strong style={{ color: 'var(--text-primary)' }}>EGP {Math.round(b.yearly).toLocaleString()}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
