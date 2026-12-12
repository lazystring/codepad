import type { Collab } from './collab';
import { colorFor } from './colors';
import type { Connection, ConnectionStatus } from './connection';
import type { CodeEditor } from './editor';
import { DEFAULT_LANGUAGE, isKeymap, isLanguage, type Keymap } from './languages';
import type { Chat } from './chat';

export interface WorkspaceElements {
  root: HTMLElement;
  title: HTMLElement;
  coders: HTMLUListElement;
  connection: HTMLElement;
  language: HTMLSelectElement;
  keymap: HTMLSelectElement;
  clear: HTMLButtonElement;
  editor: HTMLElement;
}

const KEYMAP_STORAGE_KEY = 'codepad.keymap';

/** The group view: coder list, toolbar and editor. */
export class Workspace {
  private members: string[] = [];
  private editor: CodeEditor | null = null;
  private ownName = '';

  constructor(
    private readonly el: WorkspaceElements,
    private readonly collab: Collab,
    connection: Pick<Connection, 'on' | 'onStatus'>,
    private readonly chat: Chat,
  ) {
    connection.on('joined', ({ members }) => this.setMembers(members));
    connection.on('member-joined', ({ name }) => this.setMembers([...this.members, name]));
    connection.on('member-left', ({ name }) => this.setMembers(this.members.filter((m) => m !== name)));
    connection.onStatus((status) => this.showConnection(status));

    // The language is part of the shared document, so everyone sees the same one.
    collab.settings.observe((event) => {
      if (!event.keysChanged.has('language')) return;
      this.applyLanguage();
      const by = collab.settings.get('languageSetBy');
      if (!event.transaction.local && by) this.chat.notice(`${by} changed the language to ${this.language}.`);
    });
    el.language.addEventListener('change', () => {
      collab.doc.transact(() => {
        collab.settings.set('language', el.language.value);
        collab.settings.set('languageSetBy', this.ownName);
      });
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
  }

  /** Shows the workspace; the editor itself is loaded on first use. */
  async show(name: string, group: string): Promise<void> {
    this.ownName = name;
    this.collab.setUser({ name, ...colorFor(name) });
    this.el.title.textContent = group;
    document.title = `${group} · codepad`;
    this.el.root.hidden = false;
    if (!this.editor) {
      const { createEditor } = await import('./editor');
      this.editor = createEditor(this.el.editor, this.collab, this.el.keymap.value as Keymap);
    }
    this.applyLanguage();
    this.editor.view.focus();
  }

  private get language() {
    const language = this.collab.settings.get('language');
    return isLanguage(language) ? language : DEFAULT_LANGUAGE;
  }

  private applyLanguage(): void {
    this.el.language.value = this.language;
    this.editor?.setLanguage(this.language);
  }

  private setMembers(members: string[]): void {
    this.members = members;
    this.el.coders.replaceChildren(
      ...members.map((name) => {
        const item = document.createElement('li');
        item.className = 'coder';
        item.textContent = name;
        item.style.setProperty('--coder-color', colorFor(name).color);
        if (name === this.ownName) item.classList.add('me');
        return item;
      }),
    );
  }

  private showConnection(status: ConnectionStatus): void {
    this.el.connection.dataset.status = status;
    this.el.connection.textContent =
      status === 'open' ? 'Connected' : status === 'connecting' ? 'Reconnecting…' : 'Offline, retrying…';
  }
}
