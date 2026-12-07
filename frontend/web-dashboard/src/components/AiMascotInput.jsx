import { useRef } from 'react';
import { ArrowUp } from 'lucide-react';
import './AiMascotInput.css';

export function RobotMascot({ emotion = 'idle', lookOffset = 0 }) {
  const isThinking = emotion === 'thinking';
  const eyeColor = isThinking ? '#a78bfa' : '#10b981';
  const eyeOffsetX = Math.max(-4, Math.min(4, lookOffset));

  return (
    <svg width="68" height="58" viewBox="0 0 84 72" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="botShell" x1="12" y1="8" x2="72" y2="66" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#334155" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
        <linearGradient id="botScreen" x1="18" y1="18" x2="66" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#090d16" />
          <stop offset="100%" stopColor="#111827" />
        </linearGradient>
        <pattern id="scanlines" width="4" height="4" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="4" y2="0" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
        </pattern>
      </defs>

      {/* Top Ears / Horns */}
      <path d="M22 14 L18 5 L29 11 Z" fill="#475569" />
      <path d="M62 14 L66 5 L55 11 Z" fill="#475569" />

      {/* Side Glowing Ear Pods */}
      <rect x="4" y="27" width="6" height="18" rx="3" fill={eyeColor} opacity="0.9" />
      <rect x="74" y="27" width="6" height="18" rx="3" fill={eyeColor} opacity="0.9" />

      {/* Outer Head Frame */}
      <rect x="10" y="12" width="64" height="50" rx="15" fill="url(#botShell)" stroke="rgba(255,255,255,0.18)" strokeWidth="1.5" />

      {/* Inner Visor Screen */}
      <rect x="16" y="18" width="52" height="38" rx="10" fill="url(#botScreen)" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
      <rect x="16" y="18" width="52" height="38" rx="10" fill="url(#scanlines)" />

      {/* Glowing Eyes */}
      <g transform={`translate(${eyeOffsetX}, 0)`}>
        <rect
          x="27"
          y="29"
          width="10"
          height="15"
          rx="3.5"
          fill={eyeColor}
          className={isThinking ? 'mascot-eye-thinking' : 'mascot-eye-idle'}
        />
        <rect
          x="47"
          y="29"
          width="10"
          height="15"
          rx="3.5"
          fill={eyeColor}
          className={isThinking ? 'mascot-eye-thinking' : 'mascot-eye-idle'}
        />
      </g>
    </svg>
  );
}

export function AiMascotHeader({ title, subtitle, emotion = 'idle', lookOffset = 0, rightSlot = null }) {
  return (
    <div className="mascot-header-row">
      <div className="mascot-brand">
        <div className="mascot-robot-wrap">
          <RobotMascot emotion={emotion} lookOffset={lookOffset} />
        </div>
        <div>
          <h2 className="mascot-title">{title}</h2>
          <p className="mascot-subtitle">{subtitle}</p>
        </div>
      </div>
      {rightSlot}
    </div>
  );
}

export default function AiMascotInput({
  value = '',
  onChange,
  onSubmit,
  isProcessing = false,
  placeholder = 'How can I help you today?...',
  quickPrompts = [],
  onSelectPrompt,
}) {
  const textareaRef = useRef(null);
  const canSend = Boolean(value.trim()) && !isProcessing;

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSend) onSubmit?.();
    }
  };

  return (
    <form
      className="mascot-composer"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSubmit?.();
      }}
    >
      <textarea
        ref={textareaRef}
        rows={2}
        dir="auto"
        className="mascot-textarea"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange?.(e.target.value)}
        onKeyDown={handleKeyDown}
      />

      <div className="mascot-divider-row">
        <div className="mascot-divider-line" />
        <span className={`mascot-status-dot ${isProcessing ? 'thinking' : ''}`} />
      </div>

      <div className="mascot-toolbar">
        <div className="mascot-prompts">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="mascot-prompt-chip"
              onClick={() => onSelectPrompt?.(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>

        <button
          type="submit"
          disabled={!canSend}
          aria-label="Send message"
          className={`mascot-send-btn ${canSend ? 'ready' : ''}`}
        >
          <ArrowUp size={17} />
        </button>
      </div>
    </form>
  );
}
