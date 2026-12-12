import type { ConnectionStatus } from '../src/connection';
import type { ClientMessage, ServerMessage, ServerMessageOf, ServerMessageType } from '../src/protocol';

/** Stands in for Connection: records what was sent and lets a test deliver server messages. */
export class FakeConnection {
  sent: ClientMessage[] = [];
  open = true;
  private handlers = new Map<string, Set<(message: never) => void>>();
  private statusHandlers = new Set<(status: ConnectionStatus) => void>();

  on<T extends ServerMessageType>(type: T, handler: (message: ServerMessageOf<T>) => void): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as (message: never) => void);
    return () => set.delete(handler as (message: never) => void);
  }

  onStatus(handler: (status: ConnectionStatus) => void): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  send(message: ClientMessage): boolean {
    if (!this.open) return false;
    this.sent.push(message);
    return true;
  }

  receive(message: ServerMessage): void {
    for (const handler of this.handlers.get(message.type) ?? []) (handler as (m: ServerMessage) => void)(message);
  }

  setStatus(status: ConnectionStatus): void {
    this.open = status === 'open';
    for (const handler of this.statusHandlers) handler(status);
  }

  sentOfType<T extends ClientMessage['type']>(type: T): Extract<ClientMessage, { type: T }>[] {
    return this.sent.filter((m): m is Extract<ClientMessage, { type: T }> => m.type === type);
  }
}
