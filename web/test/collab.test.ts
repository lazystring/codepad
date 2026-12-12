import { describe, expect, test } from 'vitest';
import { Collab } from '../src/collab';
import type { ClientMessage, ServerMessage } from '../src/protocol';
import { FakeConnection } from './fakes';

/**
 * An in-memory stand-in for the server's group logic (server/src/codepad/
 * groups.clj): it numbers, logs, acknowledges and relays updates. Messages
 * to coders wait in each coder's inbox until the test delivers them, so a
 * test decides exactly which edits each coder has seen.
 */
class Relay {
  coders: Coder[] = [];
  log: { seq: number; update: string }[] = [];
  seq = 0;

  handle(from: Coder, message: ClientMessage) {
    const others = this.coders.filter((c) => c !== from);
    switch (message.type) {
      case 'join':
        this.coders.push(from);
        from.inbox.push({
          type: 'joined', name: message.name, group: 'g',
          members: this.coders.map((c) => c.name), log: this.log.map((e) => e.update), seq: this.seq,
        });
        for (const c of others) c.inbox.push({ type: 'member-joined', name: message.name });
        break;
      case 'update':
        this.seq++;
        this.log.push({ seq: this.seq, update: message.update });
        from.inbox.push({ type: 'ack', seq: this.seq });
        for (const c of others) c.inbox.push({ type: 'update', seq: this.seq, update: message.update, from: from.name });
        break;
      case 'compact':
        this.log = [{ seq: message.upTo, update: message.snapshot }, ...this.log.filter((e) => e.seq > message.upTo)];
        break;
      case 'awareness':
        for (const c of others) c.inbox.push({ type: 'awareness', update: message.update });
        break;
    }
  }

  disconnect(coder: Coder) {
    this.coders = this.coders.filter((c) => c !== coder);
    coder.connection.open = false;
    for (const c of this.coders) c.inbox.push({ type: 'member-left', name: coder.name, clientId: coder.collab.clientId });
  }

  /** Delivers every waiting message, including replies those messages cause. */
  deliverAll() {
    while (this.coders.some((c) => c.inbox.length > 0)) for (const c of this.coders) c.deliver();
  }
}

class Coder {
  inbox: ServerMessage[] = [];
  connection = new FakeConnection();
  collab = new Collab(this.connection);

  /** The relay this coder talks to; replace it to simulate a server restart. */
  constructor(readonly name: string, public relay: Relay) {
    const send = this.connection.send.bind(this.connection);
    this.connection.send = (message) => {
      const sent = send(message);
      if (sent) this.relay.handle(this, message);
      return sent;
    };
  }

  join() {
    this.connection.open = true;
    this.connection.send({ type: 'join', name: this.name, group: 'g', clientId: this.collab.clientId });
    this.deliver();
  }

  deliver() {
    const messages = this.inbox.splice(0);
    for (const m of messages) this.connection.receive(m);
  }

  type(at: number, text: string) {
    this.collab.text.insert(at, text);
  }

  get code() {
    return this.collab.text.toString();
  }
}

function group(...names: string[]) {
  const relay = new Relay();
  const coders = names.map((n) => new Coder(n, relay));
  for (const c of coders) {
    c.join();
    relay.deliverAll();
  }
  return { relay, coders };
}

describe('editing together', () => {
  test('code typed by one coder appears for the other once delivered', () => {
    const { relay, coders: [ann, bob] } = group('ann', 'bob');
    ann.type(0, 'int main() {}');
    expect(bob.code).toBe('');
    relay.deliverAll();
    expect(bob.code).toBe('int main() {}');
  });

  test('two coders typing at the same spot at the same time end up with the same code', () => {
    const { relay, coders: [ann, bob] } = group('ann', 'bob');
    ann.type(0, 'x = 1;\n');
    relay.deliverAll();

    // Neither has seen the other's edit when making their own.
    ann.type(0, '// by ann\n');
    bob.type(0, '// by bob\n');
    bob.collab.text.delete(bob.code.indexOf('1'), 1);
    bob.type(bob.code.indexOf(';'), '2');
    relay.deliverAll();

    expect(ann.code).toBe(bob.code);
    expect(ann.code).toContain('// by ann\n');
    expect(ann.code).toContain('// by bob\n');
    expect(ann.code).toContain('x = 2;');
  });

  test('three coders making 300 random concurrent edits converge on the same code', () => {
    const { relay, coders } = group('ann', 'bob', 'cat');
    let seed = 7;
    const random = (n: number) => ((seed = (seed * 48271) % 2147483647) % n);
    for (let round = 0; round < 100; round++) {
      for (const coder of coders) {
        const length = coder.code.length;
        if (length > 0 && random(3) === 0) coder.collab.text.delete(random(length), 1 + random(3));
        else coder.type(random(length + 1), ['a', 'bc', '\n', '{}'][random(4)]);
      }
      if (random(4) === 0) relay.deliverAll(); // sometimes several edits pile up unseen
    }
    relay.deliverAll();
    expect(coders[1].code).toBe(coders[0].code);
    expect(coders[2].code).toBe(coders[0].code);
  });
});

describe('joining later', () => {
  test('a coder who joins later gets the existing code from the log', () => {
    const { relay, coders: [ann] } = group('ann');
    ann.type(0, 'def f():\n');
    ann.type(9, '    return 1\n');
    relay.deliverAll();

    const bob = new Coder('bob', relay);
    bob.join();
    expect(bob.code).toBe('def f():\n    return 1\n');
  });

  test('the shared language setting reaches coders who join later', () => {
    const { relay, coders: [ann] } = group('ann');
    ann.collab.settings.set('language', 'Python');
    relay.deliverAll();
    const bob = new Coder('bob', relay);
    bob.join();
    expect(bob.collab.settings.get('language')).toBe('Python');
  });
});

describe('compaction', () => {
  test('on request, a coder sends a snapshot covering every update up to the last seq it saw', () => {
    const { relay, coders: [ann, bob] } = group('ann', 'bob');
    ann.type(0, 'a');
    bob.type(0, 'b');
    relay.deliverAll(); // seq 1 and 2; ann saw 2 via update or ack
    ann.connection.receive({ type: 'compact-request' });
    expect(ann.connection.sentOfType('compact').at(-1)).toMatchObject({ upTo: 2 });
  });

  test('a coder who joins after compaction gets the same code as everyone else', () => {
    const { relay, coders: [ann, bob] } = group('ann', 'bob');
    for (let i = 0; i < 50; i++) (i % 2 ? ann : bob).type(0, String(i % 10));
    relay.deliverAll();
    ann.connection.receive({ type: 'compact-request' });
    bob.type(0, 'after-snapshot ');
    relay.deliverAll();
    expect(relay.log.length).toBeLessThan(5);

    const cat = new Coder('cat', relay);
    cat.join();
    expect(cat.code).toBe(ann.code);
    expect(cat.code.startsWith('after-snapshot ')).toBe(true);
  });
});

describe('reconnecting', () => {
  test('edits made while disconnected reach the others after rejoining', () => {
    const { relay, coders: [ann, bob] } = group('ann', 'bob');
    ann.type(0, 'shared\n');
    relay.deliverAll();

    relay.disconnect(ann);
    ann.type(ann.code.length, 'offline edit\n');
    bob.type(0, 'online edit\n');
    relay.deliverAll();
    expect(bob.code).not.toContain('offline edit');

    ann.join();
    relay.deliverAll();
    expect(ann.code).toBe(bob.code);
    expect(bob.code).toContain('offline edit');
    expect(bob.code).toContain('online edit');
  });

  test('after a server restart lost the group, the first coder to rejoin restores the code', () => {
    const { relay, coders: [ann] } = group('ann');
    ann.type(0, 'precious code');
    relay.deliverAll();

    const restarted = new Relay(); // empty: the server kept groups only in memory
    ann.relay = restarted;
    ann.join();

    const bob = new Coder('bob', restarted);
    bob.join();
    expect(bob.code).toBe('precious code');
  });
});

describe('cursors and names', () => {
  test('each coder learns the names of the others, and forgets a coder who leaves', () => {
    const { relay, coders: [ann, bob, cat] } = group('ann', 'bob', 'cat');
    for (const c of [ann, bob, cat]) c.collab.setUser({ name: c.name, color: '#fff', colorLight: '#fff3' });
    relay.deliverAll();
    expect(ann.collab.remoteUsers().map((u) => u.name).sort()).toEqual(['bob', 'cat']);

    relay.disconnect(cat);
    relay.deliverAll();
    expect(ann.collab.remoteUsers().map((u) => u.name)).toEqual(['bob']);
  });

  test('a coder who joins later learns the names of coders who were already there', () => {
    const { relay, coders: [ann] } = group('ann');
    ann.collab.setUser({ name: 'ann', color: '#fff', colorLight: '#fff3' });
    relay.deliverAll();
    const bob = new Coder('bob', relay);
    bob.join();
    relay.deliverAll();
    expect(bob.collab.remoteUsers().map((u) => u.name)).toEqual(['ann']);
  });
});
