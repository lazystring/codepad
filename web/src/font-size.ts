/** Code text sizes, in pixels, that the − and + controls step through. */
export const FONT_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32] as const;
export const DEFAULT_FONT_SIZE = 14;
export const FONT_SIZE_STORAGE_KEY = 'codepad.fontSize';

/** The size this person chose last time, or the default. */
export function storedFontSize(): number {
  const size = Number(localStorage.getItem(FONT_SIZE_STORAGE_KEY));
  return (FONT_SIZES as readonly number[]).includes(size) ? size : DEFAULT_FONT_SIZE;
}

/** The next size up (+1) or down (-1), staying at the ends of the range. */
export function stepFontSize(size: number, direction: 1 | -1): number {
  if (direction === 1) return FONT_SIZES.find((s) => s > size) ?? FONT_SIZES.at(-1)!;
  return FONT_SIZES.findLast((s) => s < size) ?? FONT_SIZES[0];
}
