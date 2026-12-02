export const THEMES = [
  { id: 'morning-dew', label: 'Morning Dew' },
  { id: 'dark', label: 'Dark' },
  { id: 'lightning-flash', label: 'Lightning Flash' },
];

const STORAGE_KEY = 'pharmacy-theme';

export function getSavedTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (THEMES.some((t) => t.id === saved)) return saved;
  } catch {
    // ignore storage access issues
  }
  return 'morning-dew';
}

export function applyTheme(themeId) {
  const valid = THEMES.some((t) => t.id === themeId) ? themeId : 'morning-dew';
  document.documentElement.setAttribute('data-theme', valid);
  try {
    localStorage.setItem(STORAGE_KEY, valid);
  } catch {
    // ignore storage access issues
  }
  return valid;
}
