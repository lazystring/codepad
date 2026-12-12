/** Mid-tone colors that read on both the light and the dark theme. */
const PALETTE = ['#e5484d', '#f76b15', '#c99400', '#30a46c', '#12a594', '#0090ff', '#8e4ec6', '#d6409f'];

/** A stable color for a coder, so everyone sees the same color for the same name. */
export function colorFor(name: string): { color: string; colorLight: string } {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  const color = PALETTE[hash % PALETTE.length];
  return { color, colorLight: `${color}33` };
}

/** One or two letters for an avatar: "Ann Lee" -> "AL", "bob" -> "BO". */
export function initials(name: string): string {
  const words = name.trim().split(/[\s._-]+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : [...(words[0] ?? '?')].slice(0, 2).join('');
  return letters.toUpperCase();
}
