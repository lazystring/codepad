const PALETTE = ['#f92672', '#a6e22e', '#66d9ef', '#fd971f', '#ae81ff', '#e6db74', '#38ccd1', '#ff6188'];

/** A stable color for a coder, so everyone sees the same color for the same name. */
export function colorFor(name: string): { color: string; colorLight: string } {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  const color = PALETTE[hash % PALETTE.length];
  return { color, colorLight: `${color}33` };
}
