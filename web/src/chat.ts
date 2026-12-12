import { colorFor } from './colors';
import type { Connection } from './connection';
import { MAX_CHAT_LENGTH } from './protocol';

export interface ChatElements {
  log: HTMLOListElement;
  typing: HTMLElement;
  form: HTMLFormElement;
  input: HTMLTextAreaElement;
}

/** How long after the last keystroke a coder stops being shown as typing. */
export const TYPING_IDLE_MS = 1000;

/**
 * The chat panel. Every name and message is inserted as text, never as
 * HTML, so nothing a coder sends can run as markup or script.
 */
export class Chat {
  private typingNames = new Set<string>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly el: ChatElements,
    private readonly connection: Pick<Connection, 'on' | 'send'>,
    private readonly ownName: () => string,
    /** Called when a message from someone else arrives. */
    private readonly onIncoming: () => void = () => {},
  ) {
    el.input.maxLength = MAX_CHAT_LENGTH;
    connection.on('chat', ({ from, text }) => {
      this.setTyping(from, false);
      this.post(from, text, false);
      this.onIncoming();
    });
    connection.on('typing', ({ from, typing }) => this.setTyping(from, typing));
    connection.on('member-joined', ({ name }) => this.notice(`${name} joined.`));
    connection.on('member-left', ({ name }) => {
      this.setTyping(name, false);
      this.notice(`${name} left.`);
    });

    el.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.sendComposed();
    });
    el.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        this.sendComposed();
      }
    });
    el.input.addEventListener('input', () => this.typed());
  }

  post(from: string, text: string, mine: boolean): void {
    const item = document.createElement('li');
    item.className = mine ? 'chat-message mine' : 'chat-message';
    const author = document.createElement('span');
    author.className = 'author';
    author.textContent = mine ? 'You' : from;
    author.style.color = colorFor(from).color;
    const body = document.createElement('p');
    body.className = 'text';
    body.textContent = text;
    item.append(author, body);
    this.append(item);
  }

  notice(text: string): void {
    const item = document.createElement('li');
    item.className = 'chat-notice';
    item.textContent = text;
    this.append(item);
  }

  private append(item: HTMLLIElement): void {
    this.el.log.append(item);
    this.el.log.scrollTop = this.el.log.scrollHeight;
  }

  private sendComposed(): void {
    const text = this.el.input.value.trim();
    if (!text) return;
    if (!this.connection.send({ type: 'chat', text })) {
      this.notice('Not connected; your message was not sent.');
      return;
    }
    this.post(this.ownName(), text, true);
    this.el.input.value = '';
    this.stopTyping();
  }

  private typed(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    else this.connection.send({ type: 'typing', typing: true });
    this.idleTimer = setTimeout(() => this.stopTyping(), TYPING_IDLE_MS);
  }

  private stopTyping(): void {
    if (!this.idleTimer) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.connection.send({ type: 'typing', typing: false });
  }

  private setTyping(name: string, typing: boolean): void {
    if (typing) this.typingNames.add(name);
    else this.typingNames.delete(name);
    const names = [...this.typingNames];
    this.el.typing.textContent =
      names.length === 0 ? '' : names.length === 1 ? `${names[0]} is typing…` : `${names.join(', ')} are typing…`;
  }
}
