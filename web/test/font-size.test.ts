// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from 'vitest';
import { DEFAULT_FONT_SIZE, FONT_SIZE_STORAGE_KEY, stepFontSize, storedFontSize } from '../src/font-size';

beforeEach(() => localStorage.clear());

describe('stepFontSize', () => {
  test('steps up and down through the list of sizes', () => {
    expect(stepFontSize(14, 1)).toBe(15);
    expect(stepFontSize(16, 1)).toBe(18);
    expect(stepFontSize(18, -1)).toBe(16);
  });

  test('stays at the smallest and largest sizes', () => {
    expect(stepFontSize(11, -1)).toBe(11);
    expect(stepFontSize(32, 1)).toBe(32);
  });

  test('a size between steps moves to the neighbouring step', () => {
    expect(stepFontSize(17, 1)).toBe(18);
    expect(stepFontSize(17, -1)).toBe(16);
  });
});

describe('storedFontSize', () => {
  test('is the default on a first visit', () => {
    expect(storedFontSize()).toBe(DEFAULT_FONT_SIZE);
  });

  test('is the saved size when it is one of the steps, and the default otherwise', () => {
    localStorage.setItem(FONT_SIZE_STORAGE_KEY, '20');
    expect(storedFontSize()).toBe(20);
    localStorage.setItem(FONT_SIZE_STORAGE_KEY, '19');
    expect(storedFontSize()).toBe(DEFAULT_FONT_SIZE);
    localStorage.setItem(FONT_SIZE_STORAGE_KEY, 'huge');
    expect(storedFontSize()).toBe(DEFAULT_FONT_SIZE);
  });
});
