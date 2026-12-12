// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { bindThemeToggle, initTheme, THEME_STORAGE_KEY, toggleTheme } from '../src/theme';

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
  document.body.innerHTML = '<button id="icon"></button><button id="text"></button>';
});

const button = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!;
const pageTheme = () => document.documentElement.dataset.theme;

function changeSystemTheme(dark: boolean) {
  systemDark = dark;
  for (const listener of systemListeners) listener();
}

describe('with no saved choice', () => {
  test('a system set to dark gives the dark theme', () => {
    systemDark = true;
    initTheme();
    expect(pageTheme()).toBe('dark');
  });

  test('a system set to light gives the light theme', () => {
    initTheme();
    expect(pageTheme()).toBe('light');
  });

  test('the page follows the system when its setting changes', () => {
    initTheme();
    changeSystemTheme(true);
    expect(pageTheme()).toBe('dark');
  });
});

describe('switching', () => {
  test('switches to the other theme and saves the choice', () => {
    initTheme();
    toggleTheme();
    expect(pageTheme()).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    toggleTheme();
    expect(pageTheme()).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  test('a saved choice beats the system setting, at load and when the system changes', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    systemDark = true;
    initTheme();
    expect(pageTheme()).toBe('light');
    changeSystemTheme(false);
    changeSystemTheme(true);
    expect(pageTheme()).toBe('light');
  });

  test('a corrupt saved value is ignored in favour of the system setting', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    systemDark = true;
    initTheme();
    expect(pageTheme()).toBe('dark');
  });
});

describe('toggle buttons', () => {
  test('an icon button and a text button both switch the theme and both name the other theme', () => {
    initTheme();
    bindThemeToggle(button('icon'), 'icon');
    bindThemeToggle(button('text'), 'text');
    expect(button('icon').getAttribute('aria-label')).toBe('Switch to dark theme');
    expect(button('text').textContent).toBe('Switch to dark theme');

    button('text').click();
    expect(pageTheme()).toBe('dark');
    expect(button('icon').getAttribute('aria-label')).toBe('Switch to light theme');
    expect(button('text').textContent).toBe('Switch to light theme');

    button('icon').click();
    expect(pageTheme()).toBe('light');
  });

  test('labels follow the system theme when it changes', () => {
    initTheme();
    bindThemeToggle(button('icon'), 'icon');
    changeSystemTheme(true);
    expect(button('icon').getAttribute('aria-label')).toBe('Switch to light theme');
  });
});
