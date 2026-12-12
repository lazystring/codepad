import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { StreamLanguage } from '@codemirror/language';
import { scheme } from '@codemirror/legacy-modes/mode/scheme';
import { Compartment, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { emacs } from '@replit/codemirror-emacs';
import { vim } from '@replit/codemirror-vim';
import { basicSetup } from 'codemirror';
import { yCollab } from 'y-codemirror.next';
import * as Y from 'yjs';
import type { Collab } from './collab';
import { editorTheme } from './editor-theme';
import { DEFAULT_LANGUAGE, type Keymap, type Language } from './languages';

const LANGUAGES: Record<Language, () => Extension> = {
  'C/C++': () => cpp(),
  Java: () => java(),
  Python: () => python(),
  JavaScript: () => javascript(),
  Scheme: () => StreamLanguage.define(scheme),
  'Plain text': () => [],
};

const KEYMAPS: Record<Keymap, () => Extension> = {
  Standard: () => [],
  Emacs: () => emacs(),
  Vim: () => vim(),
};

export interface CodeEditor {
  view: EditorView;
  setLanguage(language: Language): void;
  setKeymap(keymap: Keymap): void;
}

export interface Cursor {
  line: number;
  column: number;
}

/** A CodeMirror editor bound to the room's shared text, showing everyone else's cursor. */
export function createEditor(
  parent: HTMLElement,
  collab: Collab,
  keymap: Keymap,
  onCursor: (cursor: Cursor) => void = () => {},
): CodeEditor {
  const language = new Compartment();
  const keys = new Compartment();
  const view = new EditorView({
    parent,
    // The binding below syncs changes from now on, so start from the current text.
    doc: collab.text.toString(),
    extensions: [
      // Vim and Emacs bindings must come before the default keymaps.
      keys.of(KEYMAPS[keymap]()),
      basicSetup,
      editorTheme,
      language.of(LANGUAGES[DEFAULT_LANGUAGE]()),
      yCollab(collab.text, collab.awareness, { undoManager: new Y.UndoManager(collab.text) }),
      EditorView.updateListener.of((update) => {
        if (!update.selectionSet && !update.docChanged) return;
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        onCursor({ line: line.number, column: head - line.from + 1 });
      }),
      EditorView.contentAttributes.of({ 'aria-label': 'Code' }),
    ],
  });
  return {
    view,
    setLanguage: (name) => view.dispatch({ effects: language.reconfigure(LANGUAGES[name]()) }),
    setKeymap: (name) => view.dispatch({ effects: keys.reconfigure(KEYMAPS[name]()) }),
  };
}
