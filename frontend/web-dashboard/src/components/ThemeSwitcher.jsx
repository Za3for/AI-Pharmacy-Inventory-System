import { useState } from 'react';
import { Droplets, Moon, Zap } from 'lucide-react';
import { THEMES, applyTheme, getSavedTheme } from '../utils/theme';

const ICONS = {
  'morning-dew': Droplets,
  dark: Moon,
  'lightning-flash': Zap,
};

export default function ThemeSwitcher() {
  const [current, setCurrent] = useState(getSavedTheme);

  const handleSelect = (id) => {
    setCurrent(applyTheme(id));
  };

  return (
    <div className="theme-switcher" role="group" aria-label="Theme switcher">
      {THEMES.map((theme) => {
        const Icon = ICONS[theme.id];
        const selected = current === theme.id;
        return (
          <button
            key={theme.id}
            type="button"
            onClick={() => handleSelect(theme.id)}
            aria-pressed={selected}
            title={theme.label}
            className={`theme-chip ${selected ? 'is-selected' : ''}`}
          >
            <Icon size={13} />
            <span className="theme-chip-text">{theme.label}</span>
          </button>
        );
      })}
    </div>
  );
}
