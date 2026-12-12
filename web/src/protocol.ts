/** Messages exchanged with the codepad server (see server/src/codepad/groups.clj). */

export const MAX_NAME_LENGTH = 24;
export const MAX_CHAT_LENGTH = 2000;

export type ClientMessage =
  | { type: 'join'; name: string; group: string; clientId: number }
  | { type: 'update'; update: string }
  | { type: 'awareness'; update: string }
  | { type: 'compact'; upTo: number; snapshot: string }
  | { type: 'chat'; text: string }
  | { type: 'typing'; typing: boolean }
  | { type: 'group-info'; group: string }
  | { type: 'ping' };

export type JoinErrorReason =
  | 'name-taken'
  | 'group-full'
  | 'invalid-name'
  | 'invalid-group'
  | 'already-joined';

export type ServerMessage =
  | { type: 'joined'; name: string; group: string; members: string[]; log: string[]; seq: number }
  | { type: 'join-error'; reason: JoinErrorReason }
  | { type: 'member-joined'; name: string }
  | { type: 'member-left'; name: string; clientId: number }
  | { type: 'update'; seq: number; update: string; from: string }
  | { type: 'ack'; seq: number }
  | { type: 'compact-request' }
  | { type: 'awareness'; update: string }
  | { type: 'chat'; from: string; text: string }
  | { type: 'typing'; from: string; typing: boolean }
  | { type: 'pong'; groups: number; coders: number }
  | { type: 'group-info'; group: string; members: number }
  | { type: 'error'; reason: string };

export type ServerMessageType = ServerMessage['type'];
export type ServerMessageOf<T extends ServerMessageType> = Extract<ServerMessage, { type: T }>;

/** Yjs updates are binary; the protocol carries them as base64 text. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
