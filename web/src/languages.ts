/** Editor choices, kept apart from editor.ts so the page can use them before loading CodeMirror. */

/** The languages on offer, in the order the picker shows them. */
export const LANGUAGE_NAMES = [
  'C',
  'C++',
  'C#',
  'CSS',
  'Go',
  'Haskell',
  'HTML',
  'Java',
  'JavaScript',
  'Kotlin',
  'PHP',
  'Python',
  'Ruby',
  'Rust',
  'Scheme',
  'Shell',
  'SQL',
  'Swift',
  'TypeScript',
  'Plain text',
] as const;
export type Language = (typeof LANGUAGE_NAMES)[number];
export const DEFAULT_LANGUAGE: Language = 'C++';

/** Names that rooms may still hold from earlier versions. */
const RENAMED: Record<string, Language> = { 'C/C++': 'C++' };

export const KEYMAP_NAMES = ['Standard', 'Emacs', 'Vim'] as const;
export type Keymap = (typeof KEYMAP_NAMES)[number];

export function isLanguage(value: unknown): value is Language {
  return LANGUAGE_NAMES.includes(value as Language);
}

/** The language a room's setting names, following renames; the default for anything unknown. */
export function languageFor(value: unknown): Language {
  if (isLanguage(value)) return value;
  if (typeof value === 'string' && value in RENAMED) return RENAMED[value];
  return DEFAULT_LANGUAGE;
}

export function isKeymap(value: unknown): value is Keymap {
  return KEYMAP_NAMES.includes(value as Keymap);
}
