import { useState } from 'react';

const SLICE_COLORS = ['#34d399', '#a78bfa', '#38bdf8', '#fbbf24', '#f472b6', '#fb923c', '#2dd4bf', '#818cf8'];
const BAR_COLORS = [
  ['#f2cf9b', '#e7bc7d'],
  ['#c5caf8', '#aeb5f3'],
  ['#d8ef9f', '#c2e17e'],
  ['#9fe0d3', '#84d1c2'],
  ['#f5b7b9', '#ea9d9f'],
  ['#a8d5f7', '#89c3f0'],
];

export function DonutChart({ segments = [], centerLabel = 'Total', centerValue = '0' }) {
  const total = Math.max(1, segments.reduce((sum, s) => sum + s.value, 0));
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const arcs = segments.reduce((acc, seg, idx) => {
    const prevSum = acc.length > 0 ? acc[acc.length - 1].endFraction : 0;
    const fraction = seg.value / total;
    const strokeLength = fraction * circumference;
    const offset = -prevSum * circumference;
    return [
      ...acc,
      {
        ...seg,
        color: SLICE_COLORS[idx % SLICE_COLORS.length],
        strokeDasharray: `${strokeLength} ${circumference}`,
        strokeDashoffset: offset,
        endFraction: prevSum + fraction,
        pct: Math.round(fraction * 100),
      },
    ];
  }, []);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', padding: '8px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'center', padding: '8px 0 18px' }}>
        <div style={{ position: 'relative', width: '220px', height: '220px' }}>
          <svg viewBox="0 0 150 150" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
            <circle cx="75" cy="75" r={radius} fill="none" stroke="rgba(255, 255, 255, 0.08)" strokeWidth="20" />
            {arcs.map((arc) => (
              <circle
                key={arc.label}
                cx="75"
                cy="75"
                r={radius}
                fill="none"
                stroke={arc.color}
                strokeWidth="20"
                strokeDasharray={arc.strokeDasharray}
                strokeDashoffset={arc.strokeDashoffset}
              />
            ))}
          </svg>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
            }}
          >
            <span style={{ fontSize: '12.5px', color: 'var(--text-muted)', fontWeight: 600 }}>{centerLabel}</span>
            <strong style={{ fontSize: '26px', color: 'var(--text-primary)', fontWeight: 800 }}>{centerValue}</strong>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', flexWrap: 'wrap' }}>
        {arcs.map((arc) => (
          <div key={arc.label} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
            <span style={{ width: '9px', height: '9px', borderRadius: '999px', backgroundColor: arc.color }} />
            <span>{arc.label}</span>
            <strong style={{ color: 'var(--text-primary)' }}>{arc.pct}%</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SalesChart({ items = [], emptyMessage = 'No sales data yet.' }) {
  const [activeIdx, setActiveIdx] = useState(null);

  if (!items || items.length === 0) {
    return (
      <div style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13.5px' }}>
        {emptyMessage}
      </div>
    );
  }

  const width = 520;
  const height = 220;
  const padL = 56;
  const padR = 20;
  const padT = 24;
  const padB = 36;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;

  const maxRev = Math.max(100, ...items.map((d) => Number(d.revenueEgp || 0)));
  const yTicks = [0, Math.round(maxRev * 0.5), Math.round(maxRev)];
  const stepX = chartW / items.length;
  const barW = Math.min(34, Math.max(16, stepX * 0.45));

  const points = items.map((d, i) => {
    const val = Number(d.revenueEgp || 0);
    const x = padL + stepX * i + stepX / 2;
    const y = padT + chartH - (val / maxRev) * chartH;
    return { ...d, val, x, y, idx: i };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const active = activeIdx !== null ? points[activeIdx] : points[points.length - 1];

  return (
    <div>
      {active && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '8px 12px',
            marginBottom: '8px',
            borderRadius: '10px',
            backgroundColor: 'var(--bg-muted)',
            border: '1px solid var(--border-soft)',
            fontSize: '12.5px',
          }}
        >
          <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{active.label}</span>
          <span style={{ color: '#34d399', fontWeight: 700 }}>
            EGP {active.val.toLocaleString()} • {active.units} units
          </span>
        </div>
      )}

      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <defs>
          <linearGradient id="salesBarGlow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6ee7b7" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
        </defs>
        {yTicks.map((tick) => {
          const y = padT + chartH - (tick / maxRev) * chartH;
          return (
            <g key={tick}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="rgba(125, 165, 255, 0.12)" strokeDasharray="4 4" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fill="#8fa3c7" fontSize="10.5">
                {tick >= 1000 ? `${(tick / 1000).toFixed(1)}k` : tick}
              </text>
            </g>
          );
        })}

        {points.map((p) => {
          const barH = Math.max(8, padT + chartH - p.y);
          const isSelected = active?.idx === p.idx;
          return (
            <g
              key={`${p.label}-${p.idx}`}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setActiveIdx(p.idx)}
              onClick={() => setActiveIdx(p.idx)}
            >
              <rect
                x={p.x - barW / 2}
                y={p.y}
                width={barW}
                height={barH}
                rx="8"
                fill="url(#salesBarGlow)"
                opacity={isSelected ? 1 : 0.72}
              />
              <circle cx={p.x} cy={p.y} r="4.5" fill="#f8fafc" stroke="#6ee7b7" strokeWidth="2" />
              <text x={p.x} y={height - 12} textAnchor="middle" fill={isSelected ? '#f1f5f9' : '#8fa3c7'} fontSize="10.5" fontWeight={isSelected ? '700' : '500'}>
                {p.label.length > 10 ? p.label.slice(5) : p.label}
              </text>
            </g>
          );
        })}

        {points.length > 1 && (
          <path d={linePath} fill="none" stroke="#a78bfa" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}
      </svg>
    </div>
  );
}

export function CapsuleBarChart({ items = [], valueKey = 'salesUnits', labelKey = 'month', unitSuffix = 'units' }) {
  const [activeIndex, setActiveIndex] = useState(Math.max(0, items.length - 2));
  const maxVal = Math.max(1, ...items.map((item) => item[valueKey] || 0));

  return (
    <div style={{ paddingTop: '28px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '14px' }}>
        {items.map((item, idx) => {
          const val = item[valueKey] || 0;
          const pct = Math.max(14, Math.round((val / maxVal) * 100));
          const [c1, c2] = BAR_COLORS[idx % BAR_COLORS.length];
          const isActive = idx === activeIndex;

          return (
            <div
              key={`${item[labelKey] || 'bar'}-${idx}`}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => setActiveIndex(idx)}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer',
              }}
            >
              <div className="capsule-track">
                {isActive && (
                  <div className="capsule-tooltip">
                    {item[labelKey]} • {val.toLocaleString()} {unitSuffix}
                  </div>
                )}
                <div
                  className="capsule-fill"
                  style={{
                    height: `${pct}%`,
                    backgroundImage: `repeating-linear-gradient(-45deg, ${c1}, ${c1} 5px, ${c2} 5px, ${c2} 10px)`,
                  }}
                />
              </div>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: isActive ? 700 : 500,
                  color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {item[labelKey]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
