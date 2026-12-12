/**
 * Light and dark themes. The page follows the system setting until the
 * user picks one with the toggle; that choice is remembered.
 *
 * index.html and about.html set data-theme before first paint with the same
 * rule (see the inline script there), so the page never flashes the wrong theme.
 */

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'codepad.theme';

export function storedTheme(): Theme | null {
  const value = localStorage.getItem(THEME_STORAGE_KEY);
  return value === 'light' || value === 'dark' ? value : null;
}

function systemTheme(): Theme {
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function currentTheme(): Theme {
  return storedTheme() ?? systemTheme();
}

function apply(theme: Theme, toggle: HTMLButtonElement | null): void {
  document.documentElement.dataset.theme = theme;
  if (toggle) {
    const other = theme === 'dark' ? 'light' : 'dark';
    toggle.setAttribute('aria-label', `Switch to ${other} theme`);
    toggle.title = `Switch to ${other} theme`;
  }
}

/** Applies the theme and wires up the toggle button, if the page has one. */
export function initTheme(toggle: HTMLButtonElement | null): void {
  apply(currentTheme(), toggle);
  toggle?.addEventListener('click', () => {
    const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
    localStorage.setItem(THEME_STORAGE_KEY, next);
    apply(next, toggle);
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!storedTheme()) apply(systemTheme(), toggle);
  });
}
