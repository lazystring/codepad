/**
 * Light and dark themes. The page follows the system setting until the
 * user picks one; that choice is remembered.
 *
 * index.html sets data-theme before first paint with the same rule (see
 * the inline script there), so the page never flashes the wrong theme.
 */

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'codepad.theme';

const listeners = new Set<(theme: Theme) => void>();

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

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  for (const listener of listeners) listener(theme);
}

/** Switches to the other theme and remembers the choice. */
export function toggleTheme(): void {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
  localStorage.setItem(THEME_STORAGE_KEY, next);
  apply(next);
}

/**
 * Makes a button switch the theme, keeping its label ("Switch to dark
 * theme") in step. An icon button gets the label as its accessible name;
 * a button with text shows it.
 */
export function bindThemeToggle(button: HTMLButtonElement, kind: 'icon' | 'text'): void {
  const label = (theme: Theme) => {
    const text = `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`;
    if (kind === 'text') {
      button.textContent = text;
    } else {
      button.setAttribute('aria-label', text);
      button.title = text;
    }
  };
  listeners.add(label);
  label(currentTheme());
  button.addEventListener('click', toggleTheme);
}

/** Applies the theme and follows the system setting until the user picks one. */
export function initTheme(): void {
  apply(currentTheme());
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!storedTheme()) apply(systemTheme());
  });
}
