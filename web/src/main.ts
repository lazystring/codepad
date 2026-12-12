import './styles.css';
import { Chat } from './chat';
import { Collab } from './collab';
import { Connection } from './connection';
import { JoinForm } from './join-form';
import { Workspace } from './workspace';

function element<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from the page`);
  return el as T;
}

function serverUrl(): string {
  if (import.meta.env.VITE_SERVER_URL) return import.meta.env.VITE_SERVER_URL;
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${location.host}/web-socket`;
}

const connection = new Connection(serverUrl());
const collab = new Collab(connection);
let ownName = '';

const chat = new Chat(
  {
    log: element('chat-log'),
    typing: element('typing-status'),
    form: element('chat-form'),
    input: element('chat-input'),
  },
  connection,
  () => ownName,
);

const workspace = new Workspace(
  {
    root: element('workspace'),
    title: element('group-title'),
    coders: element('coder-list'),
    connection: element('connection-status'),
    language: element('language-select'),
    keymap: element('keymap-select'),
    clear: element('clear-button'),
    editor: element('editor'),
  },
  collab,
  connection,
  chat,
);

const joinForm = new JoinForm(
  {
    form: element('join-form'),
    group: element('group-input'),
    groupHint: element('group-hint'),
    name: element('name-input'),
    nameHint: element('name-hint'),
    button: element('join-button'),
    serverStatus: element('server-status'),
  },
  connection,
  (name, group) => connection.join(name, group, collab.clientId),
);

let inGroup = false;
let connectionLost = false;
connection.on('joined', ({ name, group }) => {
  if (inGroup) {
    if (connectionLost) chat.notice('Reconnected.');
    connectionLost = false;
    return;
  }
  inGroup = true;
  ownName = name;
  joinForm.joined();
  element('join').hidden = true;
  void workspace.show(name, group);
});

connection.on('join-error', ({ reason }) => {
  connection.forgetSession();
  if (inGroup) {
    // Rejoining after a reconnect was refused, for example because the
    // server still holds our old connection under the same name.
    chat.notice('Could not rejoin the group. Reload the page to join again.');
    return;
  }
  joinForm.showJoinError(reason);
});

connection.onStatus((status) => {
  if (inGroup && status === 'closed' && !connectionLost) {
    connectionLost = true;
    chat.notice('Connection lost. Reconnecting…');
  }
});

connection.connect();
