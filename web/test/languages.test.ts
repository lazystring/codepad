import { describe, expect, test } from 'vitest';
import { LANGUAGE_SUPPORT } from '../src/language-support';
import { DEFAULT_LANGUAGE, LANGUAGE_NAMES, languageFor } from '../src/languages';

describe('languageFor', () => {
  test('a language on offer is kept as it is', () => {
    expect(languageFor('Rust')).toBe('Rust');
  });

  test('"C/C++", which rooms may hold from earlier versions, becomes "C++"', () => {
    expect(languageFor('C/C++')).toBe('C++');
  });

  test('an unknown or missing setting gives the default', () => {
    expect(languageFor('Brainfuck')).toBe(DEFAULT_LANGUAGE);
    expect(languageFor(undefined)).toBe(DEFAULT_LANGUAGE);
  });
});

describe('language support', () => {
  test('is offered for exactly the languages in the picker', () => {
    expect(Object.keys(LANGUAGE_SUPPORT).sort()).toEqual([...LANGUAGE_NAMES].sort());
  });

  test.each(LANGUAGE_NAMES.filter((name) => name !== 'Plain text'))('%s loads to an editor extension', async (name) => {
    const support = await LANGUAGE_SUPPORT[name]();
    expect(support).toBeTruthy();
    expect(support).not.toEqual([]);
  });

  test('plain text has no highlighting', async () => {
    expect(await LANGUAGE_SUPPORT['Plain text']()).toEqual([]);
  });
});
