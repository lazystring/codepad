import type { ClientMessage, ServerMessage, ServerMessageOf, ServerMessageType } from './protocol';

/** The parts of WebSocket that Connection uses, so tests can supply a fake. */
export interface SocketLike {
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  send(data: string): void;
  close(): void;
}

export type ConnectionStatus = 'connecting' | 'open' | 'closed';

export interface ConnectionOptions {
  createSocket?: (url: string) => SocketLike;
  /** A ping is sent this often; any message from the server counts as a reply. */
  heartbeatMs?: number;
  /** After this many heartbeats without a message, the socket is replaced. */
  maxMissedHeartbeats?: number;
  /** Delay before reconnecting after a close; doubles up to maxReconnectDelayMs. */
  reconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
}

const OPEN = 1;

/**
 * A WebSocket that stays connected: it pings the server, replaces a socket
 * that has gone quiet, reconnects with backoff after a close, and rejoins
 * the group it was in.
 */
export class Connection {
  private socket: SocketLike | null = null;
  private handlers = new Map<ServerMessageType, Set<(message: never) => void>>();
  private statusHandlers = new Set<(status: ConnectionStatus) => void>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private missedHeartbeats = 0;
  private reconnectDelay: number;
  private session: { name: string; group: string; clientId: number } | null = null;
  private currentStatus: ConnectionStatus = 'closed';
  private readonly createSocket: (url: string) => SocketLike;
  private readonly heartbeatMs: number;
  private readonly maxMissedHeartbeats: number;
  private readonly baseReconnectDelay: number;
  private readonly maxReconnectDelay: number;

  constructor(
    private readonly url: string,
    options: ConnectionOptions = {},
  ) {
    this.createSocket = options.createSocket ?? ((u) => new WebSocket(u));
    this.heartbeatMs = options.heartbeatMs ?? 1000;
    this.maxMissedHeartbeats = options.maxMissedHeartbeats ?? 5;
    this.baseReconnectDelay = options.reconnectDelayMs ?? 500;
    this.maxReconnectDelay = options.maxReconnectDelayMs ?? 8000;
    this.reconnectDelay = this.baseReconnectDelay;
  }

  get status(): ConnectionStatus {
    return this.currentStatus;
  }

  /** Calls handler for each message of the given type. Returns an unsubscribe function. */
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

  connect(): void {
    this.openSocket();
    this.heartbeat ??= setInterval(() => this.beat(), this.heartbeatMs);
  }

  /** Stops reconnecting and closes the socket. */
  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.heartbeat = this.reconnectTimer = null;
    this.dropSocket();
    this.setStatus('closed');
  }

  /** Sends the message if the socket is open. Returns whether it was sent. */
  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  /** Joins a group now if connected, and again after every reconnect. */
  join(name: string, group: string, clientId: number): void {
    this.session = { name, group, clientId };
    this.send({ type: 'join', name, group, clientId });
  }

  /** Stops rejoining (for example after the server refused the join). */
  forgetSession(): void {
    this.session = null;
  }

  private openSocket(): void {
    this.dropSocket();
    this.missedHeartbeats = 0;
    this.setStatus('connecting');
    const socket = this.createSocket(this.url);
    this.socket = socket;
    socket.onopen = () => {
      this.reconnectDelay = this.baseReconnectDelay;
      this.setStatus('open');
      if (this.session) {
        const { name, group, clientId } = this.session;
        this.send({ type: 'join', name, group, clientId });
      }
      this.send({ type: 'ping' });
    };
    socket.onmessage = (event) => this.receive(event.data);
    socket.onclose = () => {
      this.socket = null;
      this.setStatus('closed');
      this.scheduleReconnect();
    };
    socket.onerror = () => {}; // a close event always follows
  }

  /** Detaches and closes the current socket so it can't fire anything later. */
  private dropSocket(): void {
    const socket = this.socket;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    socket.close();
    this.socket = null;
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.heartbeat) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, this.reconnectDelay);
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay);
  }

  private beat(): void {
    if (this.socket?.readyState !== OPEN) return;
    this.missedHeartbeats++;
    if (this.missedHeartbeats > this.maxMissedHeartbeats) {
      this.openSocket(); // the connection went quiet without closing
      return;
    }
    this.send({ type: 'ping' });
  }

  private receive(data: unknown): void {
    this.missedHeartbeats = 0;
    let message: ServerMessage;
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    for (const handler of this.handlers.get(message.type) ?? []) {
      (handler as (m: ServerMessage) => void)(message);
    }
  }

  private setStatus(status: ConnectionStatus): void {
    if (status === this.currentStatus) return;
    this.currentStatus = status;
    for (const handler of this.statusHandlers) handler(status);
  }
}
