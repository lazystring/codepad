// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { initTheme, THEME_STORAGE_KEY } from '../src/theme';

/** Stands in for the system light/dark setting, which jsdom does not have. */
let systemDark: boolean;
let systemListeners: Array<() => void>;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  systemDark = false;
  systemListeners = [];
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === '(prefers-color-scheme: dark)' && systemDark;
    },
    addEventListener: (_: 'change', listener: () => void) => systemListeners.push(listener),
  }));
  document.body.innerHTML = '<button id="toggle"></button>';
});

const toggle = () => document.querySelector<HTMLButtonElement>('#toggle')!;
const pageTheme = () => document.documentElement.dataset.theme;

function changeSystemTheme(dark: boolean) {
  systemDark = dark;
  for (const listener of systemListeners) listener();
}

describe('with no saved choice', () => {
  test('a system set to dark gives the dark theme, and the toggle offers light', () => {
    systemDark = true;
    initTheme(toggle());
    expect(pageTheme()).toBe('dark');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to light theme');
  });

  test('a system set to light gives the light theme, and the toggle offers dark', () => {
    initTheme(toggle());
    expect(pageTheme()).toBe('light');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark theme');
  });

  test('the page follows the system when its setting changes', () => {
    initTheme(toggle());
    changeSystemTheme(true);
    expect(pageTheme()).toBe('dark');
  });
});

describe('the toggle', () => {
  test('switches to the other theme and saves the choice', () => {
    initTheme(toggle());
    toggle().click();
    expect(pageTheme()).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    toggle().click();
    expect(pageTheme()).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  test('a saved choice beats the system setting, at load and when the system changes', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    systemDark = true;
    initTheme(toggle());
    expect(pageTheme()).toBe('light');
    changeSystemTheme(false);
    changeSystemTheme(true);
    expect(pageTheme()).toBe('light');
  });

  test('a page without a toggle still gets the theme', () => {
    systemDark = true;
    initTheme(null);
    expect(pageTheme()).toBe('dark');
  });

  test('a corrupt saved value is ignored in favour of the system setting', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    systemDark = true;
    initTheme(toggle());
    expect(pageTheme()).toBe('dark');
  });
});
