import type { Chat } from './chat';
import type { Collab } from './collab';
import { colorFor, initials } from './colors';
import type { Connection, ConnectionStatus } from './connection';
import type { CodeEditor, Cursor } from './editor';
import { DEFAULT_FONT_SIZE, FONT_SIZE_STORAGE_KEY, FONT_SIZES, stepFontSize, storedFontSize } from './font-size';
import { isKeymap, LANGUAGE_NAMES, languageFor, type Keymap } from './languages';
import { inviteUrl } from './room-name';

export interface WorkspaceElements {
  root: HTMLElement;
  roomBar: HTMLElement;
  roomTitle: HTMLElement;
  connection: HTMLElement;
  language: HTMLSelectElement;
  people: HTMLUListElement;
  invite: HTMLButtonElement;
  chatToggle: HTMLButtonElement;
  unread: HTMLElement;
  chatClose: HTMLButtonElement;
  chatInput: HTMLTextAreaElement;
  menu: HTMLElement;
  menuButton: HTMLButtonElement;
  fontSmaller: HTMLButtonElement;
  fontLarger: HTMLButtonElement;
  fontSize: HTMLOutputElement;
  keymap: HTMLFieldSetElement;
  clear: HTMLButtonElement;
  leave: HTMLButtonElement;
  editor: HTMLElement;
  cursor: HTMLElement;
  toast: HTMLElement;
  toastText: HTMLElement;
  toastUndo: HTMLButtonElement;
}

const KEYMAP_STORAGE_KEY = 'codepad.keymap';
/** Avatars shown before the rest are summed up as "+N". */
export const MAX_AVATARS = 5;
/** How long the "Code cleared" message, with its Undo button, stays up. */
export const TOAST_MS = 8000;
/** A clear older than this is not announced (it is old news to someone just joining). */
const CLEAR_NOTICE_WINDOW_MS = 10_000;
/** On screens narrower than this, chat is a drawer that starts closed. */
const WIDE_SCREEN = '(min-width: 56rem)';

const PERSON_ICON =
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>';

/** The room view: top bar, menu, editor and chat. */
export class Workspace {
  private members: string[] = [];
  private editor: CodeEditor | null = null;
  private ownName = '';
  private room = '';
  private unreadCount = 0;
  private fontSize = storedFontSize();
  private inviteTimer: ReturnType<typeof setTimeout> | undefined;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private undoClear: (() => void) | null = null;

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

    el.language.replaceChildren(...LANGUAGE_NAMES.map((name) => new Option(name)));

    // The language is part of the shared document, so everyone sees the same one.
    collab.settings.observe((event) => {
      if (event.transaction.local) return;
      if (event.keysChanged.has('language')) {
        this.applyLanguage();
        const by = collab.settings.get('languageSetBy');
        if (by) this.chat.notice(`${by} switched to ${this.language}.`);
      }
      const clearedAt = Number(collab.settings.get('clearedAt'));
      if (event.keysChanged.has('clearedAt') && Date.now() - clearedAt < CLEAR_NOTICE_WINDOW_MS) {
        this.chat.notice(`${collab.settings.get('clearedBy')} cleared the code.`);
      }
    });
    el.language.addEventListener('change', () => {
      collab.doc.transact(() => {
        collab.settings.set('language', el.language.value);
        collab.settings.set('languageSetBy', this.ownName);
      });
      this.applyLanguage();
      this.editor?.view.focus();
    });

    // Menu: a popover, placed under its button when it opens.
    el.menu.addEventListener('toggle', (event) => {
      if ((event as ToggleEvent).newState === 'open') this.placeMenu();
    });

    // Text size: per person, remembered, also on Ctrl/Cmd + =, - and 0 in the editor.
    this.applyFontSize(this.fontSize, false);
    el.fontSmaller.addEventListener('click', () => this.applyFontSize(stepFontSize(this.fontSize, -1)));
    el.fontLarger.addEventListener('click', () => this.applyFontSize(stepFontSize(this.fontSize, 1)));
    el.editor.addEventListener(
      'keydown',
      (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        if (event.key === '=' || event.key === '+') this.applyFontSize(stepFontSize(this.fontSize, 1));
        else if (event.key === '-') this.applyFontSize(stepFontSize(this.fontSize, -1));
        else if (event.key === '0') this.applyFontSize(DEFAULT_FONT_SIZE);
        else return;
        event.preventDefault(); // instead of zooming the whole page
      },
      { capture: true },
    );

    // Keys: per person, remembered.
    const saved = localStorage.getItem(KEYMAP_STORAGE_KEY);
    this.checkKeymap(isKeymap(saved) ? saved : 'Standard');
    el.keymap.addEventListener('change', () => {
      localStorage.setItem(KEYMAP_STORAGE_KEY, this.keymap);
      this.editor?.setKeymap(this.keymap);
    });

    el.clear.addEventListener('click', () => this.clearCode());
    el.leave.addEventListener('click', () => location.assign(location.pathname));
    el.toastUndo.addEventListener('click', () => {
      this.undoClear?.();
      this.hideToast();
    });

    el.invite.addEventListener('click', () => void this.copyInvite());
    el.chatToggle.addEventListener('click', () => this.setChatOpen(!this.chatOpen));
    el.chatClose.addEventListener('click', () => this.setChatOpen(false));

    // Ctrl/Cmd+J opens chat with the cursor in the message box, or closes it;
    // Escape in the message box goes back to the code.
    document.addEventListener('keydown', (event) => {
      if (el.root.hidden || !(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'j') return;
      event.preventDefault();
      if (this.chatOpen && document.activeElement === el.chatInput) {
        this.setChatOpen(false);
        this.editor?.view.focus();
      } else {
        this.setChatOpen(true);
        el.chatInput.focus();
      }
    });
    el.chatInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (!matchMedia(WIDE_SCREEN).matches) this.setChatOpen(false);
      this.editor?.view.focus();
    });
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
      this.editor = createEditor(this.el.editor, this.collab, this.keymap, (c) => this.showCursor(c));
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

  private placeMenu(): void {
    const button = this.el.menuButton.getBoundingClientRect();
    this.el.menu.style.top = `${button.bottom + 6}px`;
    this.el.menu.style.right = `${Math.max(8, document.documentElement.clientWidth - button.right)}px`;
  }

  private applyFontSize(size: number, save = true): void {
    this.fontSize = size;
    this.el.editor.style.setProperty('--code-font-size', `${size}px`);
    this.el.fontSize.value = String(size);
    this.el.fontSmaller.disabled = size <= FONT_SIZES[0];
    this.el.fontLarger.disabled = size >= FONT_SIZES.at(-1)!;
    if (save) localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(size));
    this.editor?.view.requestMeasure();
  }

  private get keymap(): Keymap {
    const value = this.el.keymap.querySelector<HTMLInputElement>('input:checked')?.value ?? null;
    return isKeymap(value) ? value : 'Standard';
  }

  private checkKeymap(keymap: Keymap): void {
    for (const radio of this.el.keymap.querySelectorAll<HTMLInputElement>('input')) radio.checked = radio.value === keymap;
  }

  private clearCode(): void {
    this.el.menu.hidePopover();
    const text = this.collab.text.toString();
    if (text) {
      this.collab.doc.transact(() => {
        this.collab.text.delete(0, this.collab.text.length);
        this.collab.settings.set('clearedBy', this.ownName);
        this.collab.settings.set('clearedAt', String(Date.now()));
      });
      this.undoClear = () => {
        this.collab.text.insert(0, text);
        this.undoClear = null;
      };
      this.showToast('Code cleared.');
    }
    this.editor?.view.focus();
  }

  private showToast(text: string): void {
    this.el.toastText.textContent = text;
    this.el.toast.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.hideToast(), TOAST_MS);
  }

  private hideToast(): void {
    clearTimeout(this.toastTimer);
    this.el.toast.hidden = true;
    this.undoClear = null;
    this.editor?.view.focus();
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
    return languageFor(language);
  }

  private applyLanguage(): void {
    this.el.language.value = this.language;
    void this.editor?.setLanguage(this.language);
  }

  private showCursor({ line, column }: Cursor): void {
    this.el.cursor.textContent = `Ln ${line}, Col ${column}`;
  }

  private setMembers(members: string[]): void {
    this.members = members;
    // You first, then everyone else in the order they joined.
    const ordered = [...members.filter((m) => m === this.ownName), ...members.filter((m) => m !== this.ownName)];
    const items = ordered.slice(0, MAX_AVATARS).map((name) => {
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
    // On phones, a head count takes the place of the avatars (see styles.css).
    const count = document.createElement('li');
    count.className = 'head-count';
    count.setAttribute('aria-hidden', 'true');
    count.title = ordered.join(', ');
    count.innerHTML = PERSON_ICON;
    count.append(String(ordered.length));
    items.push(count);
    this.el.people.replaceChildren(...items);
  }

  private showConnection(status: ConnectionStatus): void {
    const label = status === 'open' ? 'Connected' : status === 'connecting' ? 'Reconnecting…' : 'Offline, retrying…';
    this.el.connection.dataset.status = status;
    this.el.connection.title = label;
    this.el.connection.setAttribute('aria-label', label);
  }
}
