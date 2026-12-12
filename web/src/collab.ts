import * as Y from 'yjs';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import type { Connection } from './connection';
import { fromBase64, toBase64 } from './protocol';

/** Transaction origin for changes that came from the server. */
const REMOTE = Symbol('remote');

export interface User {
  name: string;
  color: string;
  colorLight: string;
}

/**
 * The shared state of a group: the code (a Y.Text), settings such as the
 * language (a Y.Map), and each coder's cursor and name (Yjs awareness).
 *
 * Yjs is a CRDT, so concurrent edits from any number of coders merge to the
 * same document on every client, whatever order the server relays them in.
 */
export class Collab {
  readonly doc = new Y.Doc();
  readonly text = this.doc.getText('code');
  readonly settings = this.doc.getMap<string>('settings');
  readonly awareness = new Awareness(this.doc);
  /** Highest server seq whose update this document contains. */
  private seq = 0;
  private readonly unsubscribe: Array<() => void>;

  constructor(private readonly connection: Pick<Connection, 'on' | 'send'>) {
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== REMOTE) connection.send({ type: 'update', update: toBase64(update) });
    });

    this.awareness.on('update', ({ added, updated, removed }: AwarenessChanges, origin: unknown) => {
      if (origin === REMOTE) return;
      const changed = [...added, ...updated, ...removed];
      connection.send({ type: 'awareness', update: toBase64(encodeAwarenessUpdate(this.awareness, changed)) });
    });

    this.unsubscribe = [
      connection.on('joined', ({ log, seq }) => {
        // On a rejoin this document may hold edits the server never got
        // (made while offline, or lost with the server's memory on a
        // restart). Merging is safe both ways, so apply the server's log and
        // then send everything we have.
        const hadContent = this.doc.store.clients.size > 0;
        this.applyRemote(log);
        this.seq = Math.max(this.seq, seq);
        if (hadContent) {
          connection.send({ type: 'update', update: toBase64(Y.encodeStateAsUpdate(this.doc)) });
        }
        this.broadcastAwareness();
      }),
      connection.on('update', ({ update, seq }) => {
        this.applyRemote([update]);
        this.seq = Math.max(this.seq, seq);
      }),
      connection.on('ack', ({ seq }) => {
        this.seq = Math.max(this.seq, seq);
      }),
      connection.on('compact-request', () => {
        // The server delivers updates in seq order, so this document holds
        // every update up to this.seq; the snapshot can replace them all.
        connection.send({ type: 'compact', upTo: this.seq, snapshot: toBase64(Y.encodeStateAsUpdate(this.doc)) });
      }),
      connection.on('awareness', ({ update }) => {
        applyAwarenessUpdate(this.awareness, fromBase64(update), REMOTE);
      }),
      connection.on('member-left', ({ clientId }) => {
        removeAwarenessStates(this.awareness, [clientId], REMOTE);
      }),
      connection.on('member-joined', () => this.broadcastAwareness()),
    ];
  }

  get clientId(): number {
    return this.doc.clientID;
  }

  setUser(user: User): void {
    this.awareness.setLocalStateField('user', user);
  }

  /** Names of the coders whose cursors this client knows about, except our own. */
  remoteUsers(): User[] {
    const users: User[] = [];
    this.awareness.getStates().forEach((state, clientId) => {
      if (clientId !== this.clientId && state.user) users.push(state.user as User);
    });
    return users;
  }

  destroy(): void {
    this.unsubscribe.forEach((off) => off());
    this.awareness.destroy();
    this.doc.destroy();
  }

  private applyRemote(updates: string[]): void {
    Y.transact(this.doc, () => {
      for (const update of updates) Y.applyUpdate(this.doc, fromBase64(update), REMOTE);
    }, REMOTE);
  }

  /** Sends our cursor and name, for coders who joined after we last did. */
  private broadcastAwareness(): void {
    if (!this.awareness.getLocalState()) return;
    this.connection.send({
      type: 'awareness',
      update: toBase64(encodeAwarenessUpdate(this.awareness, [this.clientId])),
    });
  }
}

interface AwarenessChanges {
  added: number[];
  updated: number[];
  removed: number[];
}
