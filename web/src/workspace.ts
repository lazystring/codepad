import type { Collab } from './collab';
import { colorFor, initials } from './colors';
import type { Connection, ConnectionStatus } from './connection';
import type { CodeEditor, Cursor } from './editor';
import { DEFAULT_LANGUAGE, isKeymap, isLanguage, type Keymap } from './languages';
import type { Chat } from './chat';
import { inviteUrl } from './room-name';

export interface WorkspaceElements {
  root: HTMLElement;
  roomBar: HTMLElement;
  roomTitle: HTMLElement;
  connection: HTMLElement;
  people: HTMLUListElement;
  invite: HTMLButtonElement;
  chatToggle: HTMLButtonElement;
  unread: HTMLElement;
  chatClose: HTMLButtonElement;
  chatInput: HTMLTextAreaElement;
  language: HTMLSelectElement;
  keymap: HTMLSelectElement;
  cursor: HTMLElement;
  clear: HTMLButtonElement;
  editor: HTMLElement;
}

const KEYMAP_STORAGE_KEY = 'codepad.keymap';
/** Avatars shown before the rest are summed up as "+N". */
export const MAX_AVATARS = 5;
/** On screens narrower than this, chat is a drawer that starts closed. */
const WIDE_SCREEN = '(min-width: 56rem)';

/** The room view: top bar, editor with its status bar, and chat. */
export class Workspace {
  private members: string[] = [];
  private editor: CodeEditor | null = null;
  private ownName = '';
  private room = '';
  private unreadCount = 0;
  private inviteTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly el: WorkspaceElements,
    private readonly collab: Collab,
    connection: Pick<Connection, 'on' | 'onStatus'>,
    private readonly chat: Chat,
  ) {
    connection.on('joined', ({ name, members }) => {
      this.ownName = name; // needed before listing members, to put "you" first
      this.setMembers(members);
    });
    connection.on('member-joined', ({ name }) => this.setMembers([...this.members, name]));
    connection.on('member-left', ({ name }) => this.setMembers(this.members.filter((m) => m !== name)));
    connection.onStatus((status) => this.showConnection(status));

    // The language is part of the shared document, so everyone sees the same one.
    collab.settings.observe((event) => {
      if (!event.keysChanged.has('language')) return;
      this.applyLanguage();
      const by = collab.settings.get('languageSetBy');
      if (!event.transaction.local && by) this.chat.notice(`${by} switched to ${this.language}.`);
    });
    el.language.addEventListener('change', () => {
      collab.doc.transact(() => {
        collab.settings.set('language', el.language.value);
        collab.settings.set('languageSetBy', this.ownName);
      });
      this.editor?.view.focus();
    });

    const saved = localStorage.getItem(KEYMAP_STORAGE_KEY);
    el.keymap.value = isKeymap(saved) ? saved : 'Standard';
    el.keymap.addEventListener('change', () => {
      const keymap = el.keymap.value as Keymap;
      localStorage.setItem(KEYMAP_STORAGE_KEY, keymap);
      this.editor?.setKeymap(keymap);
      this.editor?.view.focus();
    });

    el.clear.addEventListener('click', () => {
      collab.text.delete(0, collab.text.length); // undo (Ctrl+Z) brings it back
      this.editor?.view.focus();
    });

    el.invite.addEventListener('click', () => void this.copyInvite());
    el.chatToggle.addEventListener('click', () => this.setChatOpen(!this.chatOpen));
    el.chatClose.addEventListener('click', () => this.setChatOpen(false));
  }

  /** Called by Chat when someone else's message arrives. */
  messageArrived(): void {
    if (this.chatOpen) return;
    this.unreadCount++;
    this.el.unread.textContent = this.unreadCount > 9 ? '9+' : String(this.unreadCount);
    this.el.unread.hidden = false;
    this.el.chatToggle.setAttribute('aria-label', `Chat, ${this.unreadCount} unread`);
  }

  /** Shows the workspace; the editor itself is loaded on first use. */
  async show(name: string, room: string): Promise<void> {
    this.ownName = name;
    this.room = room;
    this.collab.setUser({ name, ...colorFor(name) });
    this.el.roomTitle.textContent = room;
    document.title = `${room} · codepad`;
    history.replaceState(null, '', inviteUrl(location.href, room));
    this.el.root.hidden = false;
    this.el.roomBar.hidden = false;
    this.setChatOpen(matchMedia(WIDE_SCREEN).matches);
    if (!this.editor) {
      const { createEditor } = await import('./editor');
      this.editor = createEditor(this.el.editor, this.collab, this.el.keymap.value as Keymap, (c) => this.showCursor(c));
    }
    this.applyLanguage();
    this.editor.view.focus();
  }

  private get chatOpen(): boolean {
    return this.el.root.classList.contains('chat-open');
  }

  private setChatOpen(open: boolean): void {
    this.el.root.classList.toggle('chat-open', open);
    this.el.chatToggle.setAttribute('aria-expanded', String(open));
    if (!open) return;
    this.unreadCount = 0;
    this.el.unread.hidden = true;
    this.el.chatToggle.setAttribute('aria-label', 'Chat');
    if (!matchMedia(WIDE_SCREEN).matches) this.el.chatInput.focus();
  }

  private async copyInvite(): Promise<void> {
    const link = inviteUrl(location.href, this.room);
    let result: string;
    try {
      await navigator.clipboard.writeText(link);
      result = 'Link copied';
    } catch {
      // Clipboard access needs a secure context; show the link instead.
      this.chat.notice(`Invite link: ${link}`);
      this.setChatOpen(true);
      result = 'Link posted in chat';
    }
    this.setInviteLabel(result, true);
    clearTimeout(this.inviteTimer);
    this.inviteTimer = setTimeout(() => this.setInviteLabel('Copy invite link', false), 2000);
  }

  private setInviteLabel(label: string, done: boolean): void {
    this.el.invite.setAttribute('aria-label', label);
    this.el.invite.title = label;
    this.el.invite.classList.toggle('done', done);
  }

  private get language() {
    const language = this.collab.settings.get('language');
    return isLanguage(language) ? language : DEFAULT_LANGUAGE;
  }

  private applyLanguage(): void {
    this.el.language.value = this.language;
    this.editor?.setLanguage(this.language);
  }

  private showCursor({ line, column }: Cursor): void {
    this.el.cursor.textContent = `Ln ${line}, Col ${column}`;
  }

  private setMembers(members: string[]): void {
    this.members = members;
    // You first, then everyone else in the order they joined.
    const ordered = [...members.filter((m) => m === this.ownName), ...members.filter((m) => m !== this.ownName)];
    const shown = ordered.slice(0, MAX_AVATARS);
    const items = shown.map((name) => {
      const item = document.createElement('li');
      item.className = name === this.ownName ? 'avatar me' : 'avatar';
      item.textContent = initials(name);
      item.title = name === this.ownName ? `${name} (you)` : name;
      item.setAttribute('aria-label', item.title);
      item.style.setProperty('--avatar-color', colorFor(name).color);
      return item;
    });
    const hidden = ordered.slice(MAX_AVATARS);
    if (hidden.length > 0) {
      const more = document.createElement('li');
      more.className = 'avatar more';
      more.textContent = `+${hidden.length}`;
      more.title = hidden.join(', ');
      more.setAttribute('aria-label', `${hidden.length} more: ${hidden.join(', ')}`);
      items.push(more);
    }
    this.el.people.replaceChildren(...items);
  }

  private showConnection(status: ConnectionStatus): void {
    const label = status === 'open' ? 'Connected' : status === 'connecting' ? 'Reconnecting…' : 'Offline, retrying…';
    this.el.connection.dataset.status = status;
    this.el.connection.title = label;
    this.el.connection.setAttribute('aria-label', label);
  }
}
