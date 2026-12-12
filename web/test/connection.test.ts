import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Connection, type ConnectionStatus, type SocketLike } from '../src/connection';
import type { ClientMessage, ServerMessage } from '../src/protocol';

class FakeSocket implements SocketLike {
  readyState = 0; // CONNECTING
  sent: ClientMessage[] = [];
  closed = false;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;

  send(data: string) {
    if (this.readyState !== 1) throw new Error('InvalidStateError: still connecting');
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  // What the server or network does:
  serverAccepts() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }
  serverSends(message: ServerMessage | string) {
    const data = typeof message === 'string' ? message : JSON.stringify(message);
    this.onmessage?.(new MessageEvent('message', { data }));
  }
  serverCloses() {
    this.readyState = 3;
    this.onclose?.(new Event('close') as CloseEvent);
  }
}

const HEARTBEAT_MS = 1000;
let sockets: FakeSocket[];
let connection: Connection;

function latestSocket() {
  return sockets[sockets.length - 1];
}

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  connection = new Connection('ws://test/web-socket', {
    createSocket: () => {
      sockets.push(new FakeSocket());
      return latestSocket();
    },
    heartbeatMs: HEARTBEAT_MS,
    maxMissedHeartbeats: 5,
    reconnectDelayMs: 500,
    maxReconnectDelayMs: 4000,
  });
});

afterEach(() => {
  connection.close();
  vi.useRealTimers();
});

describe('heartbeat', () => {
  test('a ping is sent when the socket opens and then once per heartbeat', () => {
    connection.connect();
    latestSocket().serverAccepts();
    expect(latestSocket().sent).toEqual([{ type: 'ping' }]);

    latestSocket().serverSends({ type: 'pong', groups: 0, coders: 0 });
    vi.advanceTimersByTime(3 * HEARTBEAT_MS);
    expect(latestSocket().sent.filter((m) => m.type === 'ping')).toHaveLength(4);
  });

  test('nothing is sent while the socket is still connecting', () => {
    connection.connect();
    vi.advanceTimersByTime(10 * HEARTBEAT_MS);
    expect(latestSocket().sent).toEqual([]);
    expect(sockets).toHaveLength(1);
  });

  test('a socket that stays open but silent for 6 heartbeats is replaced by exactly one new socket', () => {
    connection.connect();
    latestSocket().serverAccepts();
    vi.advanceTimersByTime(5 * HEARTBEAT_MS);
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(sockets).toHaveLength(2);
    expect(sockets[0].closed).toBe(true);

    vi.advanceTimersByTime(10 * HEARTBEAT_MS); // the new socket is still connecting
    expect(sockets).toHaveLength(2);
  });

  test('any message from the server counts as a reply to the heartbeat', () => {
    connection.connect();
    latestSocket().serverAccepts();
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(HEARTBEAT_MS);
      latestSocket().serverSends({ type: 'chat', from: 'ann', text: 'still here' });
    }
    expect(sockets).toHaveLength(1);
  });
});

describe('reconnecting', () => {
  test('after the server closes the socket, reconnects wait 500, 1000, 2000, 4000, then 4000 ms', () => {
    connection.connect();
    const delays: number[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      latestSocket().serverCloses();
      const before = sockets.length;
      let waited = 0;
      while (sockets.length === before) {
        vi.advanceTimersByTime(100);
        waited += 100;
      }
      delays.push(waited);
    }
    expect(delays).toEqual([500, 1000, 2000, 4000, 4000]);
  });

  test('a successful connection resets the reconnect delay to 500 ms', () => {
    connection.connect();
    latestSocket().serverCloses();
    vi.advanceTimersByTime(500);
    latestSocket().serverCloses();
    vi.advanceTimersByTime(1000);
    latestSocket().serverAccepts();
    latestSocket().serverCloses();
    vi.advanceTimersByTime(499);
    expect(sockets).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(4);
  });

  test('after reconnecting, the same name, group and client id are sent to rejoin', () => {
    connection.connect();
    latestSocket().serverAccepts();
    connection.join('ann', 'cs101', 42);
    latestSocket().serverCloses();
    vi.advanceTimersByTime(500);
    latestSocket().serverAccepts();
    expect(latestSocket().sent).toEqual([{ type: 'join', name: 'ann', group: 'cs101', clientId: 42 }, { type: 'ping' }]);
  });

  test('after forgetSession, reconnecting does not rejoin', () => {
    connection.connect();
    latestSocket().serverAccepts();
    connection.join('ann', 'cs101', 42);
    connection.forgetSession();
    latestSocket().serverCloses();
    vi.advanceTimersByTime(500);
    latestSocket().serverAccepts();
    expect(latestSocket().sent).toEqual([{ type: 'ping' }]);
  });

  test('a replaced socket can no longer deliver messages or trigger reconnects', () => {
    const chats: string[] = [];
    connection.on('chat', ({ text }) => chats.push(text));
    connection.connect();
    const old = latestSocket();
    old.serverAccepts();
    vi.advanceTimersByTime(6 * HEARTBEAT_MS); // replaced for being silent
    old.serverSends({ type: 'chat', from: 'ann', text: 'late' });
    old.serverCloses();
    vi.advanceTimersByTime(10_000);
    expect(chats).toEqual([]);
    expect(sockets).toHaveLength(2);
  });

  test('close() stops all reconnecting', () => {
    connection.connect();
    connection.close();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });

  test('status goes connecting, open, closed, connecting as the socket opens, drops and retries', () => {
    const statuses: ConnectionStatus[] = [];
    connection.onStatus((s) => statuses.push(s));
    connection.connect();
    latestSocket().serverAccepts();
    latestSocket().serverCloses();
    vi.advanceTimersByTime(500);
    expect(statuses).toEqual(['connecting', 'open', 'closed', 'connecting']);
  });
});

describe('messages', () => {
  test('send() returns false and sends nothing unless the socket is open', () => {
    connection.connect();
    expect(connection.send({ type: 'chat', text: 'hi' })).toBe(false);
    latestSocket().serverAccepts();
    expect(connection.send({ type: 'chat', text: 'hi' })).toBe(true);
    expect(latestSocket().sent).toContainEqual({ type: 'chat', text: 'hi' });
  });

  test('each message goes only to the handlers for its type', () => {
    const received: string[] = [];
    connection.on('chat', (m) => received.push(`chat:${m.text}`));
    connection.on('typing', (m) => received.push(`typing:${m.from}`));
    connection.connect();
    latestSocket().serverAccepts();
    latestSocket().serverSends({ type: 'chat', from: 'ann', text: 'hello' });
    latestSocket().serverSends({ type: 'ack', seq: 1 }); // no handler: ignored
    expect(received).toEqual(['chat:hello']);
  });

  test('malformed JSON from the server is ignored', () => {
    const received: unknown[] = [];
    connection.on('chat', (m) => received.push(m));
    connection.connect();
    latestSocket().serverAccepts();
    expect(() => latestSocket().serverSends('{not json')).not.toThrow();
    expect(received).toEqual([]);
  });

  test('an unsubscribed handler is no longer called', () => {
    const received: string[] = [];
    const off = connection.on('chat', (m) => received.push(m.text));
    connection.connect();
    latestSocket().serverAccepts();
    off();
    latestSocket().serverSends({ type: 'chat', from: 'ann', text: 'hello' });
    expect(received).toEqual([]);
  });
});
