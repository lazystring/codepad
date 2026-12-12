import { StreamLanguage, type StreamParser } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import type { Language } from './languages';

const legacy = (parser: StreamParser<unknown>): Extension => StreamLanguage.define(parser);

/**
 * Highlighting and indentation for each language, loaded only when a room
 * picks it, so offering more languages does not make the editor bigger.
 */
export const LANGUAGE_SUPPORT: Record<Language, () => Promise<Extension>> = {
  C: async () => (await import('@codemirror/lang-cpp')).cpp(),
  'C++': async () => (await import('@codemirror/lang-cpp')).cpp(),
  'C#': async () => legacy((await import('@codemirror/legacy-modes/mode/clike')).csharp),
  CSS: async () => (await import('@codemirror/lang-css')).css(),
  Go: async () => (await import('@codemirror/lang-go')).go(),
  Haskell: async () => legacy((await import('@codemirror/legacy-modes/mode/haskell')).haskell),
  HTML: async () => (await import('@codemirror/lang-html')).html(),
  Java: async () => (await import('@codemirror/lang-java')).java(),
  JavaScript: async () => (await import('@codemirror/lang-javascript')).javascript(),
  Kotlin: async () => legacy((await import('@codemirror/legacy-modes/mode/clike')).kotlin),
  PHP: async () => (await import('@codemirror/lang-php')).php(),
  Python: async () => (await import('@codemirror/lang-python')).python(),
  Ruby: async () => legacy((await import('@codemirror/legacy-modes/mode/ruby')).ruby),
  Rust: async () => (await import('@codemirror/lang-rust')).rust(),
  Scheme: async () => legacy((await import('@codemirror/legacy-modes/mode/scheme')).scheme),
  Shell: async () => legacy((await import('@codemirror/legacy-modes/mode/shell')).shell),
  SQL: async () => (await import('@codemirror/lang-sql')).sql(),
  Swift: async () => legacy((await import('@codemirror/legacy-modes/mode/swift')).swift),
  TypeScript: async () => (await import('@codemirror/lang-javascript')).javascript({ typescript: true }),
  'Plain text': async () => [],
};
