import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FolderOpen, Zap } from 'lucide-react';

/**
 * 3-Layer Smoked Frosted Glass Folder matching the Midnight Navy + Cyan/Violet theme:
 * 1. Curved-tab back panel with liquid Midnight Cyan/Violet streak artwork
 * 2. Middle layer holding the 4 clickable action sheets (peek at rest, fan out on hover/click)
 * 3. Curved-notch smoked frosted-glass front pocket that tilts forward on hover
 */
export default function GlassFolder({
  label = 'Quick Actions',
  meta = '4 shortcuts',
  files = [],
}) {
  const [hovered, setHovered] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);

  const isOpen = hovered || pinnedOpen;

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-start',
        paddingTop: '34px',
        perspective: '1000px',
        userSelect: 'none',
      }}
    >
      {/* Hidden SVG clipPaths for authentic curved folder tab & front pocket notch */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          <clipPath id="folderBackClip" clipPathUnits="objectBoundingBox">
            <path d="M 0,0.16 Q 0,0.08 0.08,0.08 L 0.36,0.08 Q 0.43,0.08 0.47,0.03 Q 0.50,0 0.56,0 L 0.92,0 Q 1,0 1,0.08 L 1,0.92 Q 1,1 0.92,1 L 0.08,1 Q 0,1 0,0.92 Z" />
          </clipPath>
          <clipPath id="folderFrontClip" clipPathUnits="objectBoundingBox">
            <path d="M 0,0.08 Q 0,0 0.08,0 L 0.25,0 Q 0.32,0 0.36,0.06 Q 0.40,0.12 0.48,0.12 L 0.92,0.12 Q 1,0.12 1,0.20 L 1,0.92 Q 1,1 0.92,1 L 0.08,1 Q 0,1 0,0.92 Z" />
          </clipPath>
        </defs>
      </svg>

      {/* Folder Wrapper */}
      <div
        style={{
          position: 'relative',
          height: '234px',
          width: '100%',
        }}
      >
        {/* Layer 1 (Back): Curved-Tab Liquid Streak Artwork Panel */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            clipPath: 'url(#folderBackClip)',
            background:
              'linear-gradient(128deg, #0e1733 0%, #1d3566 22%, #38bdf8 38%, #182752 50%, #a78bfa 68%, #34d399 84%, #0f1733 100%)',
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.28)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'radial-gradient(circle at 72% 18%, rgba(255, 255, 255, 0.18), transparent 45%), linear-gradient(180deg, rgba(11, 17, 36, 0.08) 0%, rgba(11, 17, 36, 0.72) 100%)',
            }}
          />
        </div>

        {/* Subtle outer glow border behind folder */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '22px',
            boxShadow: '0 22px 46px rgba(3, 8, 24, 0.5)',
            pointerEvents: 'none',
          }}
        />

        {/* Layer 2 (Middle): 4 Action Sheets peeking at rest, lifting & fanning on hover/open */}
        <div
          style={{
            position: 'absolute',
            left: '14px',
            right: '14px',
            bottom: '54px',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: '8px',
            zIndex: 2,
            transform: isOpen ? 'translateY(-46px) scale(1.02)' : 'translateY(8px) scale(0.96)',
            opacity: isOpen ? 1 : 0.65,
            transition: 'transform 0.45s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.35s ease',
            pointerEvents: isOpen ? 'auto' : 'none',
          }}
        >
          {files.map((item, idx) => {
            const Icon = item.icon;
            const tilt = isOpen ? (idx % 2 === 0 ? '-1.5deg' : '1.5deg') : '0deg';
            return (
              <Link
                key={item.href}
                to={item.href}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 11px',
                  borderRadius: '12px',
                  background: 'rgba(15, 23, 46, 0.94)',
                  border: `1px solid ${item.color}55`,
                  boxShadow: '0 10px 24px rgba(3, 8, 24, 0.48)',
                  textDecoration: 'none',
                  color: '#f8fafc',
                  fontSize: '12px',
                  fontWeight: 700,
                  transform: `rotate(${tilt})`,
                  transition: 'transform 0.25s ease, border-color 0.2s ease',
                }}
              >
                <span
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    backgroundColor: `${item.color}24`,
                    color: item.color,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {Icon && <Icon size={15} />}
                </span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.name}
                </span>
              </Link>
            );
          })}
        </div>

        {/* Layer 3 (Front): Curved-Notch Smoked Frosted-Glass Pocket */}
        <button
          type="button"
          onClick={() => setPinnedOpen((v) => !v)}
          aria-expanded={isOpen}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: isOpen ? '124px' : '188px',
            clipPath: 'url(#folderFrontClip)',
            background:
              'linear-gradient(160deg, rgba(56, 189, 248, 0.16) 0%, rgba(20, 31, 60, 0.84) 45%, rgba(13, 20, 42, 0.94) 100%)',
            backdropFilter: 'blur(18px)',
            WebkitBackdropFilter: 'blur(18px)',
            border: 'none',
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.25)',
            transformOrigin: 'bottom center',
            transform: isOpen ? 'rotateX(-22deg)' : 'rotateX(0deg)',
            transition: 'height 0.45s cubic-bezier(0.16, 1, 0.3, 1), transform 0.45s cubic-bezier(0.16, 1, 0.3, 1)',
            zIndex: 3,
            padding: '18px 20px',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            cursor: 'pointer',
            color: 'var(--text-primary)',
            textAlign: 'start',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginBottom: '2px' }}>
              <Zap size={15} color="#fbbf24" />
              <span style={{ fontSize: '16px', fontWeight: 700, color: '#f8fafc' }}>{label}</span>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
              {isOpen ? meta : `${meta} • Hover to open`}
            </div>
          </div>

          <span
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '13px',
              background: 'linear-gradient(145deg, rgba(56, 189, 248, 0.22), rgba(15, 23, 46, 0.92))',
              border: '1px solid rgba(125, 165, 255, 0.28)',
              boxShadow: '0 8px 18px rgba(3, 8, 24, 0.4)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#38bdf8',
            }}
          >
            <FolderOpen size={18} />
          </span>
        </button>
      </div>
    </div>
  );
}
