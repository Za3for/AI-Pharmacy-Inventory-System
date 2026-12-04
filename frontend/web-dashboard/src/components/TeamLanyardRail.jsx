import { useEffect, useRef, useState } from 'react';
import { Check, Shield, X } from 'lucide-react';
import './TeamLanyardRail.css';

const TONE_PALETTE = [
  { solid: '#3b82f6', deep: '#1d4ed8', glow: 'rgba(59, 130, 246, 0.35)' }, // 1: Blue
  { solid: '#10b981', deep: '#047857', glow: 'rgba(16, 185, 129, 0.35)' }, // 2: Emerald
  { solid: '#f59e0b', deep: '#b45309', glow: 'rgba(245, 158, 11, 0.35)' }, // 3: Amber
  { solid: '#8b5cf6', deep: '#6d28d9', glow: 'rgba(139, 92, 246, 0.35)' }, // 4: Violet
  { solid: '#f43f5e', deep: '#be123c', glow: 'rgba(244, 63, 94, 0.35)' }, // 5: Rose
];

const DROPS = [28, 42, 20, 36, 46, 24, 38, 30];
const REST_Z = [-1.6, 1.2, -2, 1.5, -1, 1.8, -1.3, 2];
const MAX_STRETCH = 64;

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PH';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getToneIndex(roleName = '', idx = 0) {
  const r = String(roleName).toLowerCase();
  if (r.includes('admin')) return 0;
  if (r.includes('manager')) return 1;
  if (r.includes('pharmacist')) return 2;
  if (r.includes('inventory')) return 3;
  return idx % TONE_PALETTE.length;
}

function BarcodeSvg({ seed = 1 }) {
  const bars = [];
  let x = 2;
  for (let i = 0; i < 24; i += 1) {
    const hash = ((seed * 31 + i * 17) % 5) + 1;
    const width = hash === 1 ? 1.2 : hash === 2 ? 2.1 : hash === 3 ? 3 : 1.6;
    const gap = (i % 3) + 1.5;
    if (x + width <= 108) {
      bars.push(<rect key={i} x={x} y={0} width={width} height={22} rx={0.4} fill="rgba(226, 232, 240, 0.85)" />);
    }
    x += width + gap;
  }
  return (
    <svg width="110" height="22" viewBox="0 0 110 22" aria-hidden="true">
      {bars}
    </svg>
  );
}

export default function TeamLanyardRail({
  users = [],
  branches = [],
  roles = [],
  eyebrow,
  heading,
  caption,
  isRtl = false,
  onApprove,
  onReject,
  onToggleStatus,
  onRoleChange,
  onBranchChange,
}) {
  const [flippedId, setFlippedId] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);
  const [pulls, setPulls] = useState({});
  const dragRef = useRef(null);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setFlippedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onPointerMove = (e) => {
      if (!dragRef.current) return;
      const { userId, startY, startX } = dragRef.current;
      const dy = Math.max(0, Math.min(MAX_STRETCH, e.clientY - startY));
      const dx = Math.max(-18, Math.min(18, (e.clientX - startX) * 0.25));
      if (dy > 4 || Math.abs(dx) > 4) {
        dragRef.current.moved = true;
      }
      setPulls((prev) => ({ ...prev, [userId]: { dy, dx } }));
    };

    const onPointerUp = () => {
      if (!dragRef.current) return;
      const { userId, moved } = dragRef.current;
      dragRef.current = null;
      setPulls((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      if (!moved) {
        setFlippedId((curr) => (curr === userId ? null : userId));
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const branchNameMap = new Map(branches.map((b) => [String(b.id), b.name]));
  const roleNameMap = new Map(roles.map((r) => [String(r.role_id), r.role_name]));

  const defaultEyebrow =
    eyebrow || (isRtl ? `فريق الصيدلية · ${users.length} أعضاء` : `PHARMACY TEAM · ${users.length} MEMBERS`);
  const defaultHeading =
    heading ||
    (isRtl
      ? 'فريق العمل — اضغط على أي بطاقة لقلبها وإدارتها.'
      : 'A team wall you can flip through, right on the page.');
  const defaultCaption =
    caption ||
    (flippedId
      ? isRtl
        ? 'اضغط مرة أخرى أو Esc لإرجاع البطاقة'
        : 'Click again or press Esc to turn it back'
      : isRtl
        ? 'اسحب البطاقة للأسفل أو اضغط عليها لقلبها وإدارة الصلاحيات'
        : 'Pull any badge down or click to flip & manage permissions');

  return (
    <section className="lanyard-section" aria-label={defaultEyebrow}>
      <div className="lanyard-header">
        <div className="lanyard-eyebrow">{defaultEyebrow}</div>
        <h2 className="lanyard-heading">{defaultHeading}</h2>
      </div>

      <div className="lanyard-stage">
        <div className="lanyard-rail-bar">
          <span className="lanyard-rail-cap left" />
          <span className="lanyard-rail-cap right" />
        </div>

        <div className="lanyard-track">
          {users.map((u, idx) => {
            const roleName = u.role_name || roleNameMap.get(String(u.role_id)) || 'Staff';
            const branchName = u.branch_name || branchNameMap.get(String(u.branch_id)) || (isRtl ? 'المركز الرئيسي' : 'Central HQ');
            const tone = TONE_PALETTE[getToneIndex(roleName, idx)];
            const baseDrop = DROPS[idx % DROPS.length];
            const restTilt = REST_Z[idx % REST_Z.length];
            const pull = pulls[u.user_id];
            const isFlipped = flippedId === u.user_id;
            const isHovered = hoveredId === u.user_id;

            const strapHeight = baseDrop + (pull?.dy || 0);
            const tilt = isFlipped || isHovered ? 0 : pull ? -(pull.dx * 0.4) : restTilt;
            const translateX = pull?.dx || 0;
            const badgeCode = `PH-${String(u.user_id).padStart(5, '0')}`;

            return (
              <div
                key={u.user_id}
                className={`lanyard-unit ${isFlipped ? 'is-flipped' : ''}`}
                style={{
                  '--tone-solid': tone.solid,
                  '--tone-deep': tone.deep,
                  '--tone-glow': tone.glow,
                  transform: `translateX(${translateX}px) rotate(${tilt}deg)`,
                }}
                onMouseEnter={() => setHoveredId(u.user_id)}
                onMouseLeave={() => setHoveredId((curr) => (curr === u.user_id ? null : curr))}
              >
                <div className="lanyard-hook" />
                <div className="lanyard-strap" style={{ height: `${strapHeight}px` }} />
                <div className="lanyard-reel">
                  <div className="lanyard-reel-core" />
                </div>
                <div className="lanyard-clip" />

                <div
                  className="lanyard-card-scene"
                  role="button"
                  tabIndex={0}
                  aria-pressed={isFlipped}
                  aria-label={`${u.full_name} — ${roleName}`}
                  onPointerDown={(e) => {
                    if (e.target.closest('button, select, option, label')) return;
                    dragRef.current = {
                      userId: u.user_id,
                      startY: e.clientY,
                      startX: e.clientX,
                      moved: false,
                    };
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setFlippedId((curr) => (curr === u.user_id ? null : u.user_id));
                    }
                  }}
                >
                  <div className="lanyard-card-inner">
                    {/* FRONT FACE */}
                    <div className="lanyard-face front">
                      <div className="lanyard-band">
                        <span className="lanyard-slot" />
                        <span
                          className={`lanyard-status-dot ${u.account_status || 'inactive'}`}
                          title={u.account_status}
                        />
                      </div>

                      <div className="lanyard-avatar-wrap">
                        <div className="lanyard-avatar-circle">{getInitials(u.full_name)}</div>
                      </div>

                      <div className="lanyard-front-body">
                        <div>
                          <h3 className="lanyard-name" title={u.full_name}>
                            {u.full_name}
                          </h3>
                          <p className="lanyard-role">{roleName.replace(/_/g, ' ')}</p>
                          <p className="lanyard-team" title={branchName}>
                            {branchName}
                          </p>
                        </div>

                        <div className="lanyard-barcode">
                          <BarcodeSvg seed={Number(u.user_id) || idx + 1} />
                          <span className="lanyard-barcode-id">{badgeCode}</span>
                        </div>
                      </div>
                    </div>

                    {/* BACK FACE */}
                    <div className="lanyard-face back">
                      <div className="lanyard-back-top">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                          <h3 className="lanyard-back-name" title={u.full_name}>{u.full_name}</h3>
                          <span className="lanyard-status-pill">
                            <span
                              style={{
                                width: '6px',
                                height: '6px',
                                borderRadius: '50%',
                                background:
                                  u.account_status === 'active'
                                    ? '#10b981'
                                    : u.account_status === 'pending'
                                      ? '#f59e0b'
                                      : '#64748b',
                              }}
                            />
                            {u.account_status}
                          </span>
                        </div>
                        <div className="lanyard-back-email" title={u.email}>{u.email}</div>

                        <div className="lanyard-back-controls">
                          <label className="lanyard-back-field" onClick={(e) => e.stopPropagation()}>
                            <span className="lanyard-back-label">{isRtl ? 'الدور' : 'Role'}</span>
                            <select
                              value={u.role_id}
                              className="lanyard-back-select"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => onRoleChange?.(u.user_id, e.target.value)}
                            >
                              {roles.map((r) => (
                                <option key={r.role_id} value={r.role_id}>
                                  {r.role_name}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="lanyard-back-field" onClick={(e) => e.stopPropagation()}>
                            <span className="lanyard-back-label">{isRtl ? 'الفرع' : 'Branch'}</span>
                            <select
                              value={u.branch_id || ''}
                              className="lanyard-back-select"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => onBranchChange?.(u.user_id, e.target.value || null)}
                            >
                              <option value="">{isRtl ? 'المركز الرئيسي' : 'Central (All Branches)'}</option>
                              {branches.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>

                      <div className="lanyard-back-actions">
                        {u.account_status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              className="lanyard-mini-btn approve"
                              onClick={(e) => {
                                e.stopPropagation();
                                onApprove?.(u.user_id);
                              }}
                            >
                              <Check size={12} /> {isRtl ? 'موافقة' : 'Approve'}
                            </button>
                            <button
                              type="button"
                              className="lanyard-mini-btn reject"
                              onClick={(e) => {
                                e.stopPropagation();
                                onReject?.(u.user_id);
                              }}
                            >
                              <X size={12} /> {isRtl ? 'رفض' : 'Reject'}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="lanyard-mini-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleStatus?.(u);
                            }}
                          >
                            <Shield size={12} />
                            {u.account_status === 'active'
                              ? isRtl
                                ? 'تعطيل الحساب'
                                : 'Deactivate'
                              : isRtl
                                ? 'تفعيل الحساب'
                                : 'Activate'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="lanyard-footer">{defaultCaption}</div>
    </section>
  );
}
