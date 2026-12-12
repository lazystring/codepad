import { describe, expect, test } from 'vitest';
import { colorFor, initials } from '../src/colors';

describe('initials', () => {
  test.each([
    ['Ann Lee', 'AL'],
    ['ada lovelace byron', 'AL'],
    ['bob', 'BO'],
    ['x', 'X'],
    ['mary-jane', 'MJ'],
    ['  grace   hopper ', 'GH'],
  ])('%j gives %j', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });

  test('a name starting with an emoji keeps the emoji whole', () => {
    expect(initials('🦊fox')).toBe('🦊F');
  });
});

describe('colorFor', () => {
  test('the same name always gets the same colour, with a translucent variant for selections', () => {
    expect(colorFor('ann')).toEqual(colorFor('ann'));
    expect(colorFor('ann').colorLight).toBe(`${colorFor('ann').color}33`);
  });

  test('different names spread over more than one colour', () => {
    const colors = new Set(['ann', 'bob', 'cat', 'dan', 'eve', 'fay'].map((n) => colorFor(n).color));
    expect(colors.size).toBeGreaterThan(1);
  });
});
