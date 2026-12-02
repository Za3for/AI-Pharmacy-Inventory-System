import { useState } from 'react';

const SLICE_COLORS = [
  'var(--pastel-lime)',
  'var(--pastel-mint)',
  'var(--pastel-coral)',
  'var(--pastel-lavender)',
];
const BAR_COLORS = [
  ['var(--pastel-amber)', 'rgba(242, 207, 155, 0.72)'],
  ['var(--pastel-lavender)', 'rgba(197, 202, 248, 0.72)'],
  ['var(--pastel-lime)', 'rgba(216, 239, 159, 0.72)'],
  ['var(--pastel-mint)', 'rgba(159, 224, 211, 0.72)'],
  ['var(--pastel-coral)', 'rgba(245, 183, 185, 0.72)'],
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
    <div>
      <div style={{ display: 'flex', justifyContent: 'center', padding: '8px 0 14px' }}>
        <div style={{ position: 'relative', width: '170px', height: '170px' }}>
          <svg viewBox="0 0 150 150" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
            <circle cx="75" cy="75" r={radius} fill="none" stroke="var(--bg-soft)" strokeWidth="20" />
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
            <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600 }}>{centerLabel}</span>
            <strong style={{ fontSize: '22px', color: 'var(--text-primary)', fontWeight: 800 }}>{centerValue}</strong>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', gap: '14px', flexWrap: 'wrap' }}>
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
              key={item[labelKey]}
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
