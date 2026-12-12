import { describe, expect, test } from 'vitest';
import { fromBase64, toBase64 } from '../src/protocol';

describe('base64 encoding of Yjs updates', () => {
  test('every byte value survives a round trip', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  test('an update larger than one 32 KiB encoding chunk survives a round trip', () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7) % 256);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  test('the output is standard base64, which the server validates', () => {
    expect(toBase64(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe('+/+/');
    expect(toBase64(new Uint8Array([1]))).toBe('AQ==');
  });
});
