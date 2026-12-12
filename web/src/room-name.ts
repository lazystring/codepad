const ADJECTIVES = ['quiet', 'brave', 'swift', 'calm', 'bright', 'lucky', 'clever', 'gentle', 'bold', 'happy', 'witty', 'sunny', 'cosmic', 'tidy', 'keen', 'merry'];
const NOUNS = ['otter', 'falcon', 'maple', 'comet', 'panda', 'harbor', 'pixel', 'lynx', 'cedar', 'koala', 'orbit', 'tiger', 'robin', 'meadow', 'quokka', 'nebula'];

/** A friendly random room name such as "quiet-otter-42" (at most 18 characters). */
export function randomRoomName(random: () => number = Math.random): string {
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
  return `${pick(ADJECTIVES)}-${pick(NOUNS)}-${10 + Math.floor(random() * 90)}`;
}

/** The room named in an invite link (?room=...), if any. */
export function roomFromUrl(url: string): string | null {
  const room = new URL(url).searchParams.get('room')?.trim();
  return room ? room : null;
}

/** The invite link for a room: this page's address with ?room=... */
export function inviteUrl(currentUrl: string, room: string): string {
  const url = new URL(currentUrl);
  url.search = new URLSearchParams({ room }).toString();
  url.hash = '';
  return url.toString();
}
