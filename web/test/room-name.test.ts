import { describe, expect, test } from 'vitest';
import { MAX_NAME_LENGTH } from '../src/protocol';
import { inviteUrl, randomRoomName, roomFromUrl } from '../src/room-name';

describe('randomRoomName', () => {
  test('is adjective-noun-number, with a two-digit number', () => {
    expect(randomRoomName(() => 0)).toBe('quiet-otter-10');
    expect(randomRoomName(() => 0.999)).toBe('merry-nebula-99');
  });

  test('always fits within the server limit for room names', () => {
    for (let i = 0; i < 200; i++) {
      const name = randomRoomName();
      expect(name).toMatch(/^[a-z]+-[a-z]+-\d\d$/);
      expect(name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    }
  });
});

describe('roomFromUrl', () => {
  test('reads and trims the room parameter, decoding spaces and symbols', () => {
    expect(roomFromUrl('https://codepad.test/?room=cs101')).toBe('cs101');
    expect(roomFromUrl('https://codepad.test/?room=%20Data%20%26%20AI%20')).toBe('Data & AI');
  });

  test('a link with no room, or a blank one, gives null', () => {
    expect(roomFromUrl('https://codepad.test/')).toBeNull();
    expect(roomFromUrl('https://codepad.test/?room=%20%20')).toBeNull();
  });
});

describe('inviteUrl', () => {
  test('is the same page with only the room parameter, so it round-trips through roomFromUrl', () => {
    const link = inviteUrl('https://codepad.test/?room=old&utm=x#top', 'Data & AI');
    expect(link).toBe('https://codepad.test/?room=Data+%26+AI');
    expect(roomFromUrl(link)).toBe('Data & AI');
  });
});
