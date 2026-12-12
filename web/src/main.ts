import './styles.css';
import { Chat } from './chat';
import { Collab } from './collab';
import { Connection } from './connection';
import { JoinForm } from './join-form';
import { randomRoomName, roomFromUrl } from './room-name';
import { bindThemeToggle, initTheme } from './theme';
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

initTheme();
bindThemeToggle(element('theme-toggle'), 'icon');
bindThemeToggle(element('menu-theme'), 'text');

const connection = new Connection(serverUrl());
const collab = new Collab(connection);
let ownName = '';
let workspace: Workspace;

const chat = new Chat(
  {
    log: element('chat-log'),
    typing: element('typing-status'),
    form: element('chat-form'),
    input: element('chat-input'),
  },
  connection,
  () => ownName,
  () => workspace.messageArrived(),
);

workspace = new Workspace(
  {
    root: element('workspace'),
    roomBar: element('room-bar'),
    roomTitle: element('room-title'),
    connection: element('connection-status'),
    language: element('language-select'),
    people: element('people'),
    invite: element('invite-button'),
    chatToggle: element('chat-toggle'),
    unread: element('unread-count'),
    chatClose: element('chat-close'),
    chatInput: element('chat-input'),
    menu: element('room-menu'),
    menuButton: element('menu-button'),
    fontSmaller: element('font-smaller'),
    fontLarger: element('font-larger'),
    fontSize: element('font-size'),
    keymap: element('keymap-options'),
    clear: element('clear-button'),
    leave: element('leave-button'),
    editor: element('editor'),
    cursor: element('cursor-position'),
    toast: element('toast'),
    toastText: element('toast-text'),
    toastUndo: element('toast-undo'),
  },
  collab,
  connection,
  chat,
);

const invitedRoom = roomFromUrl(location.href);
const joinForm = new JoinForm(
  {
    form: element('join-form'),
    room: element('room-input'),
    roomHint: element('room-hint'),
    name: element('name-input'),
    nameHint: element('name-hint'),
    button: element('join-button'),
    serverStatus: element('server-status'),
  },
  connection,
  (name, room) => connection.join(name, room, collab.clientId),
  invitedRoom ?? randomRoomName(),
);
joinForm.focus();

let inRoom = false;
let connectionLost = false;
connection.on('joined', ({ name, group }) => {
  if (inRoom) {
    if (connectionLost) chat.notice('Reconnected.');
    connectionLost = false;
    return;
  }
  inRoom = true;
  ownName = name;
  joinForm.joined();
  element('home').hidden = true;
  void workspace.show(name, group);
});

connection.on('join-error', ({ reason }) => {
  connection.forgetSession();
  if (inRoom) {
    // Rejoining after a reconnect was refused, for example because the
    // server still holds our old connection under the same name.
    chat.notice('Could not rejoin the room. Reload the page to join again.');
    return;
  }
  joinForm.showJoinError(reason);
});

connection.onStatus((status) => {
  if (inRoom && status === 'closed' && !connectionLost) {
    connectionLost = true;
    chat.notice('Connection lost. Reconnecting…');
  }
});

connection.connect();
