import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calculator, Delete, GripHorizontal, X } from 'lucide-react';
import { usePreferences } from '../services/preferences';

function evaluateSafeExpression(expr) {
  const cleaned = String(expr || '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\s+/g, '');
  if (!cleaned || !/^[0-9+\-*/.%()]+$/.test(cleaned)) return null;

  const tokens = cleaned.match(/\d+(?:\.\d+)?|[+\-*/()%]/g);
  if (!tokens) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseFactor() {
    const tok = peek();
    if (tok === '+' || tok === '-') {
      consume();
      const val = parseFactor();
      return val === null ? null : tok === '-' ? -val : val;
    }
    if (tok === '(') {
      consume();
      const val = parseExpr();
      if (peek() === ')') consume();
      return val;
    }
    if (tok !== undefined && /^\d+(?:\.\d+)?$/.test(tok)) {
      consume();
      let num = Number(tok);
      if (peek() === '%') {
        consume();
        num /= 100;
      }
      return Number.isFinite(num) ? num : null;
    }
    return null;
  }

  function parseTerm() {
    let left = parseFactor();
    if (left === null) return null;
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/' && right === 0) return null;
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }

  function parseExpr() {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  const result = parseExpr();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) return null;
  return Number(result.toFixed(6));
}

const KEY_ROWS = [
  ['C', '÷', '×', 'BACK'],
  ['7', '8', '9', '-'],
  ['4', '5', '6', '+'],
  ['1', '2', '3', '='],
  ['0', '.', '%', ''],
];

export default function CashierCalculatorBubble() {
  const { tr } = usePreferences();
  const [open, setOpen] = useState(false);
  const [display, setDisplay] = useState('0');
  const [justEvaluated, setJustEvaluated] = useState(false);
  const [pos, setPos] = useState(() => ({
    x: 96,
    y: typeof window !== 'undefined' ? Math.max(80, window.innerHeight - 360) : 320,
  }));
  const dragRef = useRef(null);

  const pressKey = (key) => {
    if (key === 'C') {
      setDisplay('0');
      setJustEvaluated(false);
      return;
    }
    if (key === 'BACK') {
      setDisplay((prev) => (prev.length <= 1 || prev === 'Error' ? '0' : prev.slice(0, -1)));
      setJustEvaluated(false);
      return;
    }
    if (key === '=') {
      const res = evaluateSafeExpression(display);
      setDisplay(res === null ? 'Error' : String(res));
      setJustEvaluated(true);
      return;
    }

    const isOp = ['+', '-', '×', '÷', '%'].includes(key);
    setDisplay((prev) => {
      if (prev === 'Error') return isOp ? '0' : key;
      if (justEvaluated && !isOp) {
        setJustEvaluated(false);
        return key === '.' ? '0.' : key;
      }
      setJustEvaluated(false);
      if (prev === '0' && !isOp && key !== '.') return key;
      return prev + key;
    });
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (/^[0-9.%+\-]$/.test(e.key)) {
        e.preventDefault();
        pressKey(e.key);
      } else if (e.key === '*') {
        e.preventDefault();
        pressKey('×');
      } else if (e.key === '/') {
        e.preventDefault();
        pressKey('÷');
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        pressKey('=');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        pressKey('BACK');
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const startDrag = (clientX, clientY) => {
    dragRef.current = {
      startX: clientX,
      startY: clientY,
      origX: pos.x,
      origY: pos.y,
    };

    const onMove = (ev) => {
      if (!dragRef.current) return;
      const pt = ev.touches ? ev.touches[0] : ev;
      const nextX = Math.min(window.innerWidth - 260, Math.max(8, dragRef.current.origX + (pt.clientX - dragRef.current.startX)));
      const nextY = Math.min(window.innerHeight - 320, Math.max(8, dragRef.current.origY + (pt.clientY - dragRef.current.startY)));
      setPos({ x: nextX, y: nextY });
    };

    const onEnd = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      {open && (
        <div
          dir="ltr"
          style={{
            position: 'fixed',
            left: `${pos.x}px`,
            top: `${pos.y}px`,
            zIndex: 130,
            width: '248px',
            padding: '12px',
            borderRadius: '18px',
            background: 'linear-gradient(155deg, rgba(17, 24, 39, 0.96), rgba(9, 13, 24, 0.98))',
            border: '1px solid rgba(236, 72, 153, 0.42)',
            boxShadow: '0 22px 48px rgba(2, 6, 23, 0.78)',
            backdropFilter: 'blur(14px)',
          }}
        >
          <div
            onMouseDown={(e) => startDrag(e.clientX, e.clientY)}
            onTouchStart={(e) => e.touches[0] && startDrag(e.touches[0].clientX, e.touches[0].clientY)}
            title={tr('Drag to move', 'اسحب لتحريك الحاسبة')}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px',
              cursor: 'grab',
              userSelect: 'none',
            }}
          >
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#f9a8d4', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <GripHorizontal size={14} color="#94a3b8" />
              <Calculator size={13} /> {tr('Quick Calculator', 'حاسبة سريعة')}
            </span>
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => setOpen(false)}
              aria-label={tr('Close calculator', 'إغلاق الحاسبة')}
              style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '2px', display: 'flex' }}
            >
              <X size={14} />
            </button>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(148, 163, 184, 0.16)',
              textAlign: 'right',
              fontSize: '20px',
              fontWeight: 800,
              color: '#f8fafc',
              fontVariantNumeric: 'tabular-nums',
              overflowX: 'auto',
              whiteSpace: 'nowrap',
              marginBottom: '10px',
            }}
          >
            {display}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
            {KEY_ROWS.flat().map((k, idx) => {
              if (!k) return <div key={`empty-${idx}`} />;
              const isEq = k === '=';
              const isClear = k === 'C';
              const isOp = ['÷', '×', '-', '+', '%', 'BACK'].includes(k);
              return (
                <button
                  key={`${k}-${idx}`}
                  type="button"
                  onClick={() => pressKey(k)}
                  style={{
                    height: '38px',
                    borderRadius: '10px',
                    border: '1px solid rgba(148, 163, 184, 0.16)',
                    background: isEq
                      ? 'linear-gradient(135deg, #ec4899, #8b5cf6)'
                      : isClear
                        ? 'rgba(244, 63, 94, 0.2)'
                        : isOp
                          ? 'rgba(59, 91, 255, 0.2)'
                          : 'rgba(255, 255, 255, 0.06)',
                    color: isEq ? '#ffffff' : isClear ? '#fda4af' : isOp ? '#c4b5fd' : '#f8fafc',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {k === 'BACK' ? <Delete size={15} /> : k}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={tr('Quick Calculator', 'حاسبة سريعة')}
        aria-label={tr('Toggle quick calculator', 'فتح الحاسبة السريعة')}
        style={{
          position: 'fixed',
          bottom: '24px',
          left: '96px',
          zIndex: 120,
          width: '48px',
          height: '48px',
          borderRadius: '999px',
          border: '1px solid rgba(236, 72, 153, 0.5)',
          background: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
          color: '#ffffff',
          boxShadow: '0 10px 24px rgba(236, 72, 153, 0.35)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Calculator size={20} />
      </button>
    </>,
    document.body,
  );
}
