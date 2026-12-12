/** Editor choices, kept apart from editor.ts so the page can use them before loading CodeMirror. */

export const LANGUAGE_NAMES = ['C/C++', 'Java', 'Python', 'JavaScript', 'Scheme', 'Plain text'] as const;
export type Language = (typeof LANGUAGE_NAMES)[number];
export const DEFAULT_LANGUAGE: Language = 'C/C++';

export const KEYMAP_NAMES = ['Standard', 'Emacs', 'Vim'] as const;
export type Keymap = (typeof KEYMAP_NAMES)[number];

export function isLanguage(value: unknown): value is Language {
  return LANGUAGE_NAMES.includes(value as Language);
}

export function isKeymap(value: unknown): value is Keymap {
  return KEYMAP_NAMES.includes(value as Keymap);
}
